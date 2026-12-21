// Şube seçimi ve raporlar, gerçek Postgres'te (denetim 21 Kasım 2026, "rapor" grubu; docs/SUBE.md; P4:
// tests/sube-rapor.test.ts'in kaynağa bakan denetimlerinin yerine):
// - #6: Gelir-gider'in ciro, açık gün ve ay notu formun şubesinin ay satırına yazılır ("Tümü"nde birden çok kasa açıkken ve
//   online kanalda yazılmaz); sayfa yazılacak şubeyi ve kilidi ızgaraya verir, "Tümü"de notu söyler;
// - #26: Bugün ve zil yöneticide "Tümü"de birden çok kasa açıkken şube şube, değilse tek kasanın (seçili şube; tek kasa
//   açıkken o) raporlarını okur;
// - #27: Genel bakış'ın "Yaklaşan ödemeler" kartı ve gecikme satırı Ödemeler alanının kapsamıyla (şube kipinde şubenin),
//   cari uyarıları firmanın, nakit planı kendi alanıyla; Bugün'ün ödemeleri ve kontrol bekleyen faturaları da seçimle.
//
// Kurulum tests/helpers/para-altin-db.ts'inki (iki şubeli tohum, Tuzla'nın satırları TZ_MARK'lı). SUBE_RAPOR_TEST_DATABASE_URL
// verilmezse atlanır. Bir Postgres sunucusunun adresi: test kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: SUBE_RAPOR_TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres npx tsx --test tests/sube-rapor-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { and, eq } from "drizzle-orm";
import { isValidElement, type ReactElement } from "react";

import { ALL_BRANCHES, MONTH_TOTALS_LOCKED_TEXT, monthWriteLock, monthWriteNote } from "../src/lib/branches";
import * as s from "../src/server/db/schema";
import { girisYap, kur, type Ortam } from "./helpers/para-altin-db";
import { coz, istemciKancalari } from "./helpers/sunucu-cizimi";

const SERVER_URL = process.env.SUBE_RAPOR_TEST_DATABASE_URL;
const DB_NAME = `laffogato_sube_rapor_${process.pid}`;

type Oge = ReactElement<Record<string, unknown>>;

/** Çözülmüş ağaçta yüklemi tutan öğeler */
function ara(n: unknown, yuklem: (el: Oge) => boolean, out: Oge[] = []): Oge[] {
  if (Array.isArray(n)) for (const x of n) ara(x, yuklem, out);
  else if (isValidElement(n)) {
    const el = n as Oge;
    if (yuklem(el)) out.push(el);
    for (const v of Object.values(el.props ?? {})) if (isValidElement(v) || Array.isArray(v)) ara(v, yuklem, out);
  }
  return out;
}
const adi = (el: Oge) => {
  const t = el.type as { name?: string; displayName?: string } | string;
  return typeof t === "string" ? t : (t.displayName ?? t.name ?? "");
};

describe("Şube seçimi ve raporlar, veritabanında", { skip: !SERVER_URL && "SUBE_RAPOR_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  let pnl: typeof import("../src/server/actions/pnl");
  let sales: typeof import("../src/server/actions/sales");
  let listBranches: typeof import("../src/server/branches").listBranches;

  before(async () => {
    o = await kur(SERVER_URL!, DB_NAME, "yok");
    istemciKancalari("/panel");
    pnl = await import("../src/server/actions/pnl");
    sales = await import("../src/server/actions/sales");
    ({ listBranches } = await import("../src/server/branches"));
  });

  after(async () => {
    await o?.kapat();
  });

  const aySatiri = async (sube: string) => {
    const [r] = await o.db.select().from(s.months).where(and(eq(s.months.month, o.ay), eq(s.months.branchId, sube)));
    return r ? { posRevenue: r.posRevenue, openDays: r.openDays, note: r.note } : null;
  };
  const hata = (r: { ok: boolean; error?: string }) => (r.ok ? null : r.error);

  test("#6 ay hücreleri: Tümü'de birden çok kasa açıkken ve online kanalda yazılmaz; formun şubesinin satırına yazılır, öteki şubeninkine dokunulmaz", async () => {
    const tuzla = await aySatiri("tuzla");
    // Şubesiz gönderim (eski sekme): Tümü'de ve kanalda red, Tuzla'ya düşülmez
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    assert.equal(hata(await pnl.setMonthField(o.ay, "posRevenue", 1_234)), MONTH_TOTALS_LOCKED_TEXT);
    assert.equal(hata(await pnl.setMonthField(o.ay, "openDays", 12)), MONTH_TOTALS_LOCKED_TEXT);
    assert.equal(hata(await pnl.setMonthNote(o.ay, "Tuzla'ya inerdi")), MONTH_TOTALS_LOCKED_TEXT);
    await girisYap(o, o.users.admin, "online");
    const kanal = monthWriteLock("online", await listBranches());
    assert.ok(kanal);
    assert.equal(hata(await pnl.setMonthField(o.ay, "posRevenue", 1_234)), kanal);
    assert.equal(hata(await pnl.setMonthNote(o.ay, "Kanalın notu")), kanal);
    assert.deepEqual(await aySatiri("tuzla"), tuzla, "Tuzla'nın satırı değişmedi");

    // Formun şubesi (sayfanın gösterdiği): Tümü seçiliyken de Marina'nın satırına
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    assert.equal(hata(await pnl.setMonthField(o.ay, "posRevenue", 4_321, "marina")), null);
    assert.equal(hata(await pnl.setMonthField(o.ay, "openDays", 21, "marina")), null);
    assert.equal(hata(await pnl.setMonthNote(o.ay, "Marina'nın ilk notu", "marina")), null);
    // Aynı satıra ikinci yazım satırı günceller (anahtar ay + şube)
    assert.equal(hata(await pnl.setMonthNote(o.ay, "Marina'nın notu", "marina")), null);
    assert.deepEqual(await aySatiri("marina"), { posRevenue: 4_321, openDays: 21, note: "Marina'nın notu" });
    assert.deepEqual(await aySatiri("tuzla"), tuzla, "Tuzla'nın satırı değişmedi");

    // Şubesiz gönderen eski sekme şube seçiliyken o şubeye yazar
    await girisYap(o, o.users.admin, "marina");
    assert.equal(hata(await pnl.setMonthNote(o.ay, "Eski sekmenin notu")), null);
    assert.equal((await aySatiri("marina"))?.note, "Eski sekmenin notu");
    assert.deepEqual(await aySatiri("tuzla"), tuzla);

    // Satışlar'ın ay bilgisi de formun şubesine
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    const r = await sales.saveMonthInfo({ month: o.ay, openDays: 19, posRevenue: 5_555, discounts: null, offRevenue: null, note: "Satışlar'dan", branchId: "marina" });
    assert.equal(hata(r), null);
    assert.deepEqual(await aySatiri("marina"), { posRevenue: 5_555, openDays: 19, note: "Satışlar'dan" });
    assert.deepEqual(await aySatiri("tuzla"), tuzla);
  });

  test("#6 Gelir-gider sayfası: yazılacak şube ve kilit ızgaraya; Tümü'de birden çok kasa açıkken not", async () => {
    const PnlPage = (await import("../src/app/panel/gelir-gider/page")).default as unknown as (p: { searchParams: Promise<Record<string, string>> }) => unknown;
    const sayfa = async (kapsam: string) => {
      await girisYap(o, o.users.admin, kapsam);
      const agac = await coz(PnlPage({ searchParams: Promise.resolve({}) }));
      const [izgara] = ara(agac, (e) => adi(e) === "PnlGrid");
      assert.ok(izgara, `${kapsam}: ızgara`);
      const notlar = ara(agac, (e) => adi(e) === "Notice").map((e) => e.props.title);
      return { lock: izgara.props.openDaysLocked, branch: izgara.props.writeBranch, notlar };
    };
    const subeler = await listBranches();
    const tumu = await sayfa(ALL_BRANCHES);
    assert.equal(tumu.lock, MONTH_TOTALS_LOCKED_TEXT);
    assert.equal(tumu.branch, null);
    assert.ok(tumu.notlar.includes(monthWriteNote(ALL_BRANCHES, subeler)), JSON.stringify(tumu.notlar));
    const marina = await sayfa("marina");
    assert.deepEqual([marina.lock, marina.branch], [null, "marina"]);
    assert.ok(!marina.notlar.includes(monthWriteNote(ALL_BRANCHES, subeler)));
    const kanal = await sayfa("online");
    assert.deepEqual([kanal.lock, kanal.branch], [monthWriteLock("online", subeler), null]);
  });
  test("#26 Bugün ve zil: Tümü'de birden çok kasa açıkken şube şube; seçili şubede onun kasası; tek kasa açıkken Tümü o kasanın", async () => {
    const { loadToday } = await import("../src/server/data/today");
    const { getCurrentUser } = await import("../src/server/auth/dal");
    const { loadPanelNotifications } = await import("../src/server/actions/notifications");
    const kasa = async () => (await loadToday((await getCurrentUser())!)).facts.cash;
    const zil = async () => (await loadPanelNotifications()).filter((n) => n.group === "kasa").map((n) => n.title);
    const kim = (r: { submittedByName?: string | null } | null | undefined) => r?.submittedByName ?? null;

    // Tümü, iki kasa: her şube kendi dünüyle
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    const tumu = await kasa();
    assert.deepEqual(
      tumu?.tills?.map((t) => [t.id, kim(t.yesterday)]),
      [
        ["tuzla", "TZMARK Can"],
        ["marina", "Ayşe Marina"],
      ],
    );
    const tumuZil = await zil();

    // Şube seçili: yalnız onun kasası
    await girisYap(o, o.users.admin, "marina");
    const marina = await kasa();
    assert.equal(marina?.tills, undefined);
    assert.equal(kim(marina?.yesterday), "Ayşe Marina");
    const marinaZil = await zil();
    assert.ok(marinaZil.length > 0 && marinaZil.every((t) => t.endsWith(" · Marina")), JSON.stringify(marinaZil));
    await girisYap(o, o.users.admin, "tuzla");
    const tuzlaZil = await zil();
    assert.ok(tuzlaZil.length > 0 && tuzlaZil.every((t) => t.endsWith(" · Tuzla")), JSON.stringify(tuzlaZil));
    // Tümü'nün zili iki şubenin kendi zillerinin toplamı (bir şubenin raporu ötekinin eksiğini örtmez, eksik de uydurmaz)
    assert.deepEqual([...tumuZil].sort(), [...tuzlaZil, ...marinaZil].sort());

    // Marina kapalı (tek kasa) ve Tuzla dünü girmemiş: Tümü Tuzla'nın kasasıdır, Marina'nın raporu onun eksiğini örtmez
    const [dun] = await o.db.select().from(s.cashReports).where(and(eq(s.cashReports.date, o.seed.d1), eq(s.cashReports.branchId, "tuzla")));
    await o.db.delete(s.cashReports).where(eq(s.cashReports.id, dun.id));
    await o.db.update(s.branches).set({ active: false }).where(eq(s.branches.id, "marina"));
    try {
      await girisYap(o, o.users.admin, ALL_BRANCHES);
      const tek = await kasa();
      assert.equal(tek?.tills, undefined);
      assert.equal(tek?.yesterday, null);
      assert.deepEqual(await zil(), ["Dünkü kasa raporu girilmedi"]);
    } finally {
      await o.db.update(s.branches).set({ active: true }).where(eq(s.branches.id, "marina"));
      await o.db.insert(s.cashReports).values(dun);
    }
  });

  test("#27 Genel bakış: Yaklaşan ödemeler Ödemeler alanının kapsamıyla (şube kipinde şubenin, firma kipinde hepsi); cari uyarısı firmanın; nakit planı kendi alanıyla", async () => {
    const { loadToday } = await import("../src/server/data/today");
    const { getCurrentUser } = await import("../src/server/auth/dal");
    const Dash = (await import("../src/app/panel/page")).default as unknown as (p: { searchParams: Promise<Record<string, string>> }) => unknown;
    // Faturası 45 gündür gelmeyen alım (cari, işletme geneli)
    await o.db.insert(s.supplierEntries).values({ supplierId: o.seed.suppliers.marina, kind: "borc", date: "2026-09-01", amount: 700, costMode: "fatura", description: "Geç alım", createdByName: "Yönetici" });
    const CARI = "Faturası 45 gündür gelmeyen alım";
    const genelBakis = async (kapsam: string) => {
      await girisYap(o, o.users.admin, kapsam);
      const agac = await coz(Dash({ searchParams: Promise.resolve({}) }));
      const [kart] = ara(agac, (e) => adi(e) === "DashboardPayments");
      assert.ok(kart, `${kapsam}: ödemeler kartı`);
      const uyarilar = ara(agac, (e) => adi(e) === "DashboardAlerts").flatMap((e) => (e.props.items as { title: string }[]).map((x) => x.title));
      // Nakit planı kendi alanıyla (Ödemeler'inkiyle değil)
      const [plan] = ara(agac, (e) => adi(e) === "DashboardCashPlan");
      const facts = (await loadToday((await getCurrentUser())!)).facts;
      const bugun = facts.payments;
      // "Bu ayın işleri"nin üstündeki gecikme satırı da aynı listeden
      const gecikme = ara(agac, (e) => adi(e) === "Notice" && e.props.tone === "bad").map((e) => String(e.props.title));
      return { kalemler: (kart.props.items as { title: string }[]).map((x) => x.title), not: kart.props.note ?? null, uyarilar, gecikme, nakit: JSON.stringify(plan?.props ?? null), inceleme: facts.invoices?.review, bugun: JSON.stringify(bugun) };
    };
    const tuzlaninMi = (k: string) => k.includes("TZMARK");
    const [{ branchView: eskiGorunum }] = await o.db.select({ branchView: s.users.branchView }).from(s.users).where(eq(s.users.id, o.users.admin));
    try {
      const tumu = await genelBakis(ALL_BRANCHES);
      assert.ok(tumu.kalemler.some(tuzlaninMi) && tumu.kalemler.some((k) => k.startsWith("Marina")), JSON.stringify(tumu.kalemler));
      assert.ok(tumu.uyarilar.includes(CARI));
      assert.equal(tumu.gecikme.length, 1, "işletmenin geciken ödemesi");
      assert.ok(tumu.bugun.includes("TZMARK"));
      assert.equal(tumu.inceleme, 2, "kontrol bekleyen faturalar: iki şubenin");

      // Şube kipi: Marina'nın kalemleri; işletme geneli kayıtlar tek satır not, cari uyarısı yok
      const sube = await genelBakis("marina");
      assert.ok(sube.kalemler.length > 0 && sube.kalemler.every((k) => !tuzlaninMi(k)) && sube.kalemler.some((k) => k.startsWith("Marina")), JSON.stringify(sube.kalemler));
      assert.match(String(sube.not), /işletme geneli kayıt · Tümü'de/);
      assert.ok(!sube.uyarilar.includes(CARI));
      assert.deepEqual(sube.gecikme, [], "Marina'nın geciken ödemesi yok");
      assert.ok(!sube.bugun.includes("TZMARK"), "Bugün'ün ödemeleri de şubenin");
      assert.equal(sube.inceleme, 1, "Bugün'ün kontrol bekleyen faturası da şubenin");
      assert.notEqual(sube.nakit, "null");
      assert.notEqual(sube.nakit, tumu.nakit, "nakit planı şubenin");

      // Firma kipi (Hesabım › Şube görünümü): Marina seçiliyken de bütün şubelerin ödemeleri ve cari uyarısı
      await o.db.update(s.users).set({ branchView: { odemeler: "firma" } }).where(eq(s.users.id, o.users.admin));
      const firma = await genelBakis("marina");
      assert.ok(firma.kalemler.some(tuzlaninMi), JSON.stringify(firma.kalemler));
      assert.ok(firma.uyarilar.includes(CARI));
      assert.deepEqual(firma.gecikme, tumu.gecikme);
      assert.ok(firma.bugun.includes("TZMARK"), "Bugün'ün ödemeleri de firmanın");
      assert.equal(firma.nakit, sube.nakit, "nakit planı kendi alanıyla: şubenin");
      await o.db.update(s.users).set({ branchView: { nakit: "firma" } }).where(eq(s.users.id, o.users.admin));
      const nakitFirma = await genelBakis("marina");
      assert.equal(nakitFirma.nakit, tumu.nakit, "nakit planı firma kipinde firmanın");
      assert.deepEqual(nakitFirma.kalemler, sube.kalemler, "ödemeler yine şubenin");
    } finally {
      await o.db.update(s.users).set({ branchView: eskiGorunum }).where(eq(s.users.id, o.users.admin));
    }
  });
});
