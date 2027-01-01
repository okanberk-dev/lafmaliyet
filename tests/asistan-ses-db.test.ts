// Asistanın (ElevenLabs ajanı) araç ucu gerçek Postgres'te (docs/ASISTAN-SES.md): uç (src/app/api/asistan-ses/arac/[ad])
// gerçek bağımlılıklarla çağrılır. Ayar kaydı yoksa ve ortam değişkeni yoksa 404; kullanıcı veritabanından yeniden
// okunur (pasif, rolü değişmiş, parolası değişmiş 403); müdür yalnız kendi şubesi; personel 403; gerçek okuyucularla
// araç yanıtı (makine değeri + okunur biçim), vardiyada ücret alanı yok; her okuma İşlem geçmişi'ne "asistan-sesli"
// aracıyla kısa satır yazar ve başka hiçbir tabloya yazmaz. Panel oturumu (çerez) yok; ElevenLabs'e istek gitmez.
//
// ASISTAN_SES_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını (lm_asistan_ses_<pid>)
// açar, migration'ları uygular, sonunda siler.
// Çalıştırma: ASISTAN_SES_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/asistan-ses-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { supplierMatchKey } from "../src/app/panel/faturalar/rules";
import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { businessDate } from "../src/lib/cash-report";
import { addDays, todayTR } from "../src/lib/reminders";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.ASISTAN_SES_TEST_DATABASE_URL;
const DB_NAME = `lm_asistan_ses_${process.pid}`;
const ARAC_GIZLI = "db-testi-arac-gizli-degeri-en-az-otuz-iki-karakter";
const OTURUM_ANAHTARI = "db-testi-oturum-imza-anahtari-en-az-otuz-iki-karakter";

type Post = (req: Request, ctx: { params: Promise<{ ad: string }> }) => Promise<Response>;

describe("Asistan araç ucu: veritabanıyla kapı ve okuma", { skip: !SERVER_URL && "ASISTAN_SES_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let POST: Post;
  let belirtecUret: typeof import("../src/server/asistan-ses/belirtec").belirtecUret;
  const ids = { admin: 0, manager: 0, accountant: 0, staff: 0, passive: 0 };
  const today = businessDate(new Date());
  const yesterday = addDays(today, -1);
  // Ödemeler ve hatırlatıcılar takvim gününe bakar; kasa günü (today) 00:00–05:00 arası dündür. Vadeler takvim günüyle
  // yazılır ki gece koşan CI'da da "bugün" sayılsın
  const takvim = todayTR(new Date());

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, {
      DATABASE_URL: url.href,
      AUTH_SECRET: "asistan-ses-testi-icin-en-az-otuz-iki-karakterlik-anahtar",
      AGENT_TOOL_SECRET: ARAC_GIZLI,
      AGENT_SESSION_SECRET: OTURUM_ANAHTARI,
      ELEVENLABS_API_KEY: "sahte-anahtar-istek-gitmez",
    });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.branches).values(DEFAULT_BRANCHES.map((b) => ({ ...b }))).onConflictDoNothing();
    const branch = DEFAULT_BRANCHES[0].id;
    const ins = async (email: string, name: string, role: "admin" | "manager" | "accountant" | "staff", over: Record<string, unknown> = {}) =>
      (await db.insert(s.users).values({ email, name, passwordHash: "x", role, ...over }).returning({ id: s.users.id }))[0].id;
    ids.admin = await ins("yonetici@test.local", "Yönetici Ayşe", "admin");
    ids.manager = await ins("mudur@test.local", "Müdür Ali", "manager", { branchId: branch });
    ids.accountant = await ins("muhasebe@test.local", "Muhasebeci Can", "accountant");
    ids.staff = await ins("personel@test.local", "Personel Efe", "staff", { branchId: branch });
    ids.passive = await ins("pasif@test.local", "Pasif Yönetici", "admin", { active: false });
    await db.insert(s.shifts).values({ branchId: branch, date: today, personRef: "n:efe", personName: "Personel Efe", kind: "work", startMin: 540, endMin: 1020, note: "GİZLİ NOT" });
    // Öteki şubenin kayıtları: müdür ve daraltılmış kapsam bunları hiç görmemeli
    const otherBranch = DEFAULT_BRANCHES[1].id;
    await db.insert(s.shifts).values({ branchId: otherBranch, date: today, personRef: "n:deniz", personName: "Personel Deniz", kind: "work", startMin: 540, endMin: 1020 });
    await db.insert(s.cashReports).values([
      { date: yesterday, branchId: branch, zTotal: 1234.5, submittedByName: "Kasiyer" },
      { date: yesterday, branchId: otherBranch, zTotal: 98765.25, submittedByName: "Kasiyer" },
    ]);
    // Ödemeler: kişi adlı maaş hatırlatıcısı (işletme geneli) ve iki şubenin aidatı (Tür=Kira), hepsi bugün
    await db.insert(s.reminders).values([
      { title: "Zeynep maaşı", kind: "maas", amount: 28000, dueDate: takvim, anchorDate: takvim, repeat: "monthly" },
      { title: "Birinci aidat", kind: "kira", amount: 1500, dueDate: takvim, anchorDate: takvim, branchId: branch },
      { title: "Ikinci aidat", kind: "kira", amount: 2500, dueDate: takvim, anchorDate: takvim, branchId: otherBranch },
    ]);
    ({ belirtecUret } = await import("../src/server/asistan-ses/belirtec"));
    ({ POST } = (await import("../src/app/api/asistan-ses/arac/[ad]/route")) as unknown as { POST: Post });
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const branch = () => DEFAULT_BRANCHES[0].id;
  const other = () => DEFAULT_BRANCHES[1].id;

  function cagir(ad: string, uid: number, rol: "admin" | "manager" | "accountant" | "staff", govde: unknown = {}, over: { sv?: number; kapsam?: "hepsi" | string[]; gizli?: string } = {}) {
    const belirtec = belirtecUret({ uid, rol, sv: over.sv ?? 1, kapsam: over.kapsam ?? (rol === "manager" || rol === "staff" ? [branch()] : "hepsi"), kanal: "sesli" }, OTURUM_ANAHTARI);
    const req = new Request(`http://localhost:3111/api/asistan-ses/arac/${ad}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-agent-secret": over.gizli ?? ARAC_GIZLI, "x-asistan-oturum": belirtec, "x-forwarded-for": "203.0.113.9" },
      body: JSON.stringify(govde),
    });
    return POST(req, { params: Promise.resolve({ ad }) });
  }

  // PEL-2: deneme modu varsayılan açık (yalnız yönetici); bu dosya PEL-1'in rol matrisini sınar: deneme kapalı, üç rol
  // (deneme modu ve ikinci kilit tests/asistan-ses-pel2.test.ts'te)
  const ayar = (enabled: boolean) => {
    // Kayıtlı ayarda kalan muhasebeci (rol 4 Aralık 2026'da kaldırıldı) okunurken düşer
    const value = { enabled, deneme: false, roller: ["admin", "manager", "accountant"] };
    return db.insert(s.integrationState).values({ key: "asistan.settings", value }).onConflictDoUpdate({ target: s.integrationState.key, set: { value } });
  };

  const logRows = () => db.select().from(s.activityLog).where(eq(s.activityLog.action, "Asistan okuması"));

  test("kapalı: ayar kaydı yokken, ayar kapalıyken ve ortam değişkeni yokken 404", async () => {
    assert.equal((await cagir("ara", ids.admin, "admin", { metin: "süt" })).status, 404);
    await ayar(false);
    assert.equal((await cagir("ara", ids.admin, "admin", { metin: "süt" })).status, 404);
    await ayar(true);
    const saved = process.env.ELEVENLABS_API_KEY;
    delete process.env.ELEVENLABS_API_KEY;
    try {
      assert.equal((await cagir("ara", ids.admin, "admin", { metin: "süt" })).status, 404);
    } finally {
      process.env.ELEVENLABS_API_KEY = saved;
    }
    assert.equal((await logRows()).length, 0);
  });

  test("açık: yönetici okur, yanıt makine değeri taşır, İşlem geçmişi 'asistan-sesli' kısa satır yazar", async () => {
    await ayar(true);
    const res = await cagir("ara", ids.admin, "admin", { metin: "süt" });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { tamam: boolean; arac: string; veri: { aranan: string; toplam: number } };
    assert.equal(body.tamam, true);
    assert.equal(body.arac, "ara");
    assert.equal(body.veri.aranan, "süt");
    const rows = await logRows();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].via, "asistan-sesli");
    assert.equal(rows[0].userId, ids.admin);
    assert.equal(rows[0].userName, "Yönetici Ayşe");
    assert.match(rows[0].detail ?? "", / · varsayılan dönem$/);
  });

  test("ret: yanlış gizli değer, pasif kullanıcı, değişmiş rol ve oturum sürümü, personel, muhasebecinin Bugün'ü 403", async () => {
    await ayar(true);
    const before = (await logRows()).length;
    const yasak = async (res: Response, neden: string) => {
      assert.equal(res.status, 403, neden);
      assert.deepEqual(await res.json(), { tamam: false, hata: "bu işlem için yetkin yok" }, neden);
    };
    const warn = console.warn;
    console.warn = () => {};
    try {
      await yasak(await cagir("ara", ids.admin, "admin", { metin: "süt" }, { gizli: `${ARAC_GIZLI}-yanlis` }), "gizli değer");
      await yasak(await cagir("ara", ids.passive, "admin", { metin: "süt" }), "pasif");
      await yasak(await cagir("ara", ids.accountant, "admin", { metin: "süt" }), "rolü belirteçtekinden farklı");
      await yasak(await cagir("ara", ids.admin, "admin", { metin: "süt" }, { sv: 2 }), "oturum sürümü");
      for (const ad of ["ara", "vardiya", "kasa_raporlari", "bugun_ozeti", "menu_durumu"]) await yasak(await cagir(ad, ids.staff, "staff", {}), `personel ${ad}`);
      // Kaldırılan rol (muhasebeci): belirteci hiç üretilemez
      assert.throws(() => cagir("bugun_ozeti", ids.accountant, "accountant"), /Belirteç yükü geçersiz/);
      await yasak(await cagir("urun_karliligi", ids.manager, "manager"), "müdür kârlılık");
      // Rol sonradan değişti: belirteç müdür, kişi artık personel
      await db.update(s.users).set({ role: "staff" }).where(eq(s.users.id, ids.manager));
      await yasak(await cagir("vardiya", ids.manager, "manager"), "müdür personele düştü");
    } finally {
      console.warn = warn;
      await db.update(s.users).set({ role: "manager" }).where(eq(s.users.id, ids.manager));
    }
    assert.equal((await logRows()).length, before, "ret işlem geçmişine yazmaz");
  });

  test("şubelerle sınırlı yönetici: eski belirteci her araçta düşer, oturum açamaz; asıl yönetici bayraklıyken de sınırsız, asıl olmaktan çıkınca sürüm artmadan düşer", async () => {
    await ayar(true);
    const { oturumIstegi } = await import("../src/server/asistan-ses/oturum");
    const { sesOturumDeps } = await import("../src/server/asistan-ses/varsayilan");
    const eski = process.env.LADMIN_ANA_ADMIN;
    const warn = console.warn;
    console.warn = () => {};
    const oturumAc = (arada: () => Promise<unknown>) =>
      oturumIstegi(new Request("http://localhost:3111/api/asistan-ses/oturum", { method: "POST", body: "{}" }), {
        ...sesOturumDeps,
        env: { ...process.env, ELEVENLABS_PANEL_AGENT_ID: "ajan" },
        sameOrigin: () => true,
        dil: async () => "tr",
        oturum: async () => (await arada(), { id: ids.admin }),
        signedUrl: async () => assert.fail("ElevenLabs adresi istendi"),
      });
    const surum = async () => (await db.select({ v: s.users.sessionVersion }).from(s.users).where(eq(s.users.id, ids.admin)))[0].v;
    try {
      // Belirteç kişi asıl yöneticiyken alındı (bayrağı da açık): çalışır
      process.env.LADMIN_ANA_ADMIN = "yonetici@test.local";
      await db.update(s.users).set({ branchScoped: true }).where(eq(s.users.id, ids.admin));
      const v = await surum();
      assert.equal((await cagir("vardiya", ids.admin, "admin")).status, 200, "olumlu denetim");
      // Asıl yönetici değişti: oturum sürümü artmadı, belirtecin imzası ve süresi geçerli
      process.env.LADMIN_ANA_ADMIN = "baska@test.local";
      assert.equal(await surum(), v);
      for (const ad of ["vardiya", "kasa_raporlari", "bugun_ozeti", "fiyat_onerisi"]) assert.equal((await cagir(ad, ids.admin, "admin")).status, 403, ad);
      // Oturum ucu kişiyi sınırsız okuduktan sonra, yeniden okumadan önce sınırlandı
      await db.update(s.users).set({ branchScoped: false }).where(eq(s.users.id, ids.admin));
      const res = await oturumAc(() => db.update(s.users).set({ branchScoped: true }).where(eq(s.users.id, ids.admin)));
      assert.equal(res.status, 403);
      assert.doesNotMatch(await res.text(), /belirtec|signedUrl/);
    } finally {
      console.warn = warn;
      if (eski === undefined) delete process.env.LADMIN_ANA_ADMIN;
      else process.env.LADMIN_ANA_ADMIN = eski;
      await db.update(s.users).set({ branchScoped: false }).where(eq(s.users.id, ids.admin));
    }
  });

  test("müdür: kendi şubesinin vardiyası (ücret ve not yok); başka şube 403", async () => {
    await ayar(true);
    const res = await cagir("vardiya", ids.manager, "manager", {});
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.match(text, /Personel Efe/);
    assert.doesNotMatch(text, /GİZLİ NOT|ucret|ücret|maas|wage/i);
    const warn = console.warn;
    console.warn = () => {};
    try {
      const r = await cagir("vardiya", ids.manager, "manager", { sube: DEFAULT_BRANCHES[1].name });
      assert.equal(r.status, 403);
      assert.equal((await cagir("vardiya", ids.manager, "manager", {}, { kapsam: [other()] })).status, 403);
    } finally {
      console.warn = warn;
    }
    const rows = await db.select().from(s.activityLog).where(and(eq(s.activityLog.userId, ids.manager), eq(s.activityLog.via, "asistan-sesli")));
    assert.equal(rows.length, 1);
    assert.equal(rows[0].branchId, branch());
  });

  test("Bugün ve bekleyen işler oturumsuz, kişiyle okunur (yönetici ve müdür); zil bu kanalda yok", async () => {
    await ayar(true);
    for (const [uid, rol] of [
      [ids.admin, "admin"],
      [ids.manager, "manager"],
    ] as const) {
      const bugun = await cagir("bugun_ozeti", uid, rol);
      assert.equal(bugun.status, 200, `${rol} bugün: ${await bugun.clone().text()}`);
      assert.equal(((await bugun.json()) as { tamam: boolean }).tamam, true);
      const bekleyen = await cagir("bekleyen_isler", uid, rol);
      assert.equal(bekleyen.status, 200, `${rol} bekleyen`);
      const b = (await bekleyen.json()) as { veri: { not: string; zil: unknown[]; hatirlaticilarim: { adet: number } } };
      assert.deepEqual(b.veri.zil, []);
      assert.equal(typeof b.veri.hatirlaticilarim.adet, "number");
      assert.match(b.veri.not, /bu kanalda okunmaz/);
    }
  });

  test("okuma araçları yazmaz: iş tabloları değişmez (yalnız İşlem geçmişi satırı)", async () => {
    await ayar(true);
    const count = async () => (await db.execute(sql`select (select count(*) from shifts) + (select count(*) from users) + (select count(*) from cash_reports) + (select count(*) from assistant_ops) as n`)) as unknown as { n: string }[];
    const before = (await count())[0].n;
    assert.equal((await cagir("kasa_raporlari", ids.admin, "admin", { baslangic: today, bitis: today })).status, 200);
    assert.equal((await cagir("menu_durumu", ids.admin, "admin")).status, 200);
    assert.equal((await count())[0].n, before);
  });

  test("dar sürüm: odemeler ve tedarikci_ozeti her rolde 404 (nakit planı dahil); Bugün'ün Ödemeler satırı yalnız sayı", async () => {
    await ayar(true);
    for (const [uid, rol] of [
      [ids.admin, "admin"],
      [ids.manager, "manager"],
    ] as const) {
      for (const [ad, govde] of [
        ["odemeler", { aralik: "hafta", nakitPlani: true }],
        ["tedarikci_ozeti", {}],
      ] as const) {
        const res = await cagir(ad, uid, rol, govde);
        assert.equal(res.status, 404, `${rol} ${ad}`);
      }
    }
    const bugun = await cagir("bugun_ozeti", ids.admin, "admin");
    const text = await bugun.text();
    assert.equal(bugun.status, 200, text);
    assert.doesNotMatch(text, /Zeynep|28000|28\.000|aidat|1\.500|2\.500|4\.000/i, "Bugün ad ve tutar taşımamalı");
    // Zeynep maaşı + iki şubenin aidatı, hepsi bugün: yalnız sayı. Gece 00:00–05:00 arası iş günü takvim gününden bir geridir:
    // aynı üç ödeme "gecikti" sayılır (saat bağımlı kalmasın diye iki biçim de kabul)
    assert.match(text, /Bugün 3 ödeme var; ayrıntı panelde\.|Bugün 0 ödeme var, 3 ödeme gecikti; ayrıntı panelde\./);
  });

  test("sızıntılar: önceki turların kalemleri, kasa raporu notu ve kasa çıkışı asistan kanalında görünmez; MCP ve panel asistanı aynen", async () => {
    await ayar(true);
    const KIRAZLI = "kirazli";
    await db.insert(s.branches).values({ ...DEFAULT_BRANCHES[1], id: KIRAZLI, name: "Kirazlı", sortOrder: 9 });
    const personeller = await db
      .insert(s.staff)
      .values([
        { name: "Mehmet Kaya", netSalary: 31_111, branchId: branch() },
        { name: "Ali Yıldız", netSalary: 30_303, branchId: other() },
        { name: "Kiraz Demir", netSalary: 29_292, branchId: other(), active: false },
      ])
      .returning({ id: s.staff.id });
    type Hatirlatici = { title: string; kind: "odeme" | "vergi" | "kira" | "maas" | "fatura" | "diger"; amount: number; note?: string; branchId?: string };
    // Önceki dört turun sızıntı örnekleri (bugün vadeli: Bugün'ün Ödemeler satırına girer)
    const sizintilar: Hatirlatici[] = [
      { title: "Ahmet maaş + SGK", kind: "odeme", amount: 41_234 },
      { title: "Zeynep haftalık ücret", kind: "odeme", amount: 7_321 },
      { title: "Ayşe ikramiye", kind: "odeme", amount: 5_432 },
      { title: "Mehmet'e 3.000 ₺", kind: "odeme", amount: 3_000 },
      { title: "Barista", kind: "maas", amount: 27_777 },
      { title: "Garson haftalığı", kind: "odeme", amount: 6_789 },
      { title: "Kıdem ödemesi (Ayşe)", kind: "odeme", amount: 54_321 },
      { title: "SGK 12.345 ₺ Kasım", kind: "vergi", amount: 12_345 },
      { title: "Kiraz Demir", kind: "odeme", amount: 8_802 },
      { title: "Su yevmiye", kind: "odeme", amount: 8_804 },
      { title: "Ayşe telefon parası", kind: "odeme", amount: 8_805 },
      { title: "Garson haftalığı", kind: "odeme", amount: 8_807, branchId: KIRAZLI },
      { title: "Elektrik Mehmet Kaya", kind: "fatura", amount: 8_811 },
      { title: "Kira avansı", kind: "kira", amount: 8_813 },
      { title: "Doğalgaz", kind: "fatura", amount: 8_814, note: "Kaya Mehmet evi" },
      { title: "Dükkan kirası", kind: "kira", amount: 20_202 },
    ];
    const eklenen = await db
      .insert(s.reminders)
      .values(sizintilar.map((o) => ({ ...o, dueDate: takvim, anchorDate: takvim })))
      .returning({ id: s.reminders.id });
    const kartlar = await db
      .insert(s.suppliers)
      .values(["Avansas", "Ali Yıldız", "Süt Çiftliği"].map((name) => ({ name, key: supplierMatchKey(name) })))
      .returning({ id: s.suppliers.id, name: s.suppliers.name });
    // Faturaların ve faturasız borcun vadesi de takvim günü: MCP'nin "bu hafta"sı (odemeler, aralik: "hafta") takvim gününden
    // o haftanın pazarına kadardır. Haftanın her günü ve gece 00:00–05:00 arası da içinde kalan tek vade budur (kasa günü + 2
    // cumartesi 05:00'ten pazar gece yarısına kadar gelecek haftaya düşüyordu)
    const faturalar = await db
      .insert(s.invoices)
      .values(
        [
          { supplier: "Avansas", payable: 1_111 },
          { supplier: "Ali Yıldız", payable: 17_171 },
        ].map((f) => ({ ...f, source: "parasut" as const, amount: f.payable, date: today, dueDate: takvim, category: "Mal alışı", unpaid: true })),
      )
      .returning({ id: s.invoices.id });
    const sut = kartlar.find((k) => k.name === "Süt Çiftliği")!;
    const [borc] = await db
      .insert(s.supplierEntries)
      .values({ supplierId: sut.id, kind: "borc", date: today, dueDate: takvim, amount: 4_321, description: "Kasım maaşı", costMode: "devir", createdByName: "Test" })
      .returning({ id: s.supplierEntries.id });
    const [kisisel] = await db
      .insert(s.userReminders)
      .values({ userId: ids.admin, title: "Mehmet'e 3.000 ₺ avans", dueDate: takvim, anchorDate: takvim })
      .returning({ id: s.userReminders.id });
    // Bu turun örnekleri: dünün kasa raporu notunda avans (kasa eksik: satır Şimdi'de, ayrıntısıyla), kasadan çıkan tek
    // satır (kişinin avansı) ve kasadan faturalı alım satırı
    await db
      .update(s.cashReports)
      .set({ note: "Mehmet Kaya'ya 2.500 TL avans verildi", cashOut: 2_222, cashOutNote: "Ali Yıldız avans", cashDiff: -50 })
      .where(and(eq(s.cashReports.date, yesterday), eq(s.cashReports.branchId, branch())));
    const [cikis] = await db
      .insert(s.cashOuts)
      .values({ date: yesterday, branchId: branch(), kind: "harcama", amount: 2_222, store: "Ali Yıldız avans", description: "Ali Yıldız avans", docType: "fatura", createdByName: "Test" })
      .returning({ id: s.cashOuts.id });
    const ADLAR =
      /Ahmet|Zeynep|Ayşe|Mehmet|Barista|Garson|Kıdem|SGK|Ali Yıldız|Süt Çiftliği|Kasım maaşı|avans|Kiraz Demir|yevmiye|Elektrik|Kaya Mehmet|Doğalgaz|Dükkan|Avansas|aidat/i;
    const TUTARLAR =
      /41234|41\.234|7321|7\.321|5432|5\.432|3\.000|27777|27\.777|6789|6\.789|54321|54\.321|12345|12\.345|17171|17\.171|1111|1\.111|4321|4\.321|31111|31\.111|88[01]\d|8\.8[01]\d|20202|20\.202|2222|2\.222|2\.500/;
    try {
      // Asistan kanalı: Bugün (yönetici "Tümü"de ve müdür kendi şubesinde), kasa raporları, bekleyen işler, ay özeti
      for (const [uid, rol] of [
        [ids.admin, "admin"],
        [ids.manager, "manager"],
      ] as const) {
        const bugun = await (await cagir("bugun_ozeti", uid, rol)).text();
        assert.doesNotMatch(bugun, ADLAR, `${rol} Bugün adı taşımamalı`);
        assert.doesNotMatch(bugun, TUTARLAR, `${rol} Bugün tutarı taşımamalı`);
        assert.doesNotMatch(bugun, /Not:/i, `${rol} Bugün kasa notu`);
        // Ödemeler satırı yalnız yöneticinin Bugün'ünde (müdürün Bugün'ü personelinki gibi)
        if (rol === "admin") assert.match(bugun, /Bugün \d+ ödeme var; ayrıntı panelde\./, "Ödemeler yalnız sayı");
      }
      const yBugun = JSON.parse(await (await cagir("bugun_ozeti", ids.admin, "admin")).text()) as { veri: { siradakiIs: unknown; simdi: unknown[] } };
      assert.match(JSON.stringify(yBugun.veri), /kasadan faturalı alım Faturalar'da yok \(ayrıntı panelde\)/, "kasa çıkışı satırı açıklamasız");
      for (const [uid, rol] of [
        [ids.admin, "admin"],
        [ids.manager, "manager"],
      ] as const) {
        const kasa = await (await cagir("kasa_raporlari", uid, rol, { baslangic: yesterday, bitis: yesterday })).text();
        assert.doesNotMatch(kasa, /2222|2\.222|gunIcindeCikan|avans|Ali Yıldız|Mehmet/, `${rol} kasa_raporlari kasa çıkışı`);
        assert.match(kasa, /1234\.5/);
      }
      const bekleyen = await (await cagir("bekleyen_isler", ids.admin, "admin")).text();
      assert.doesNotMatch(bekleyen, /Mehmet|3\.000|avans/, "kişinin hatırlatıcısı");
      assert.ok((JSON.parse(bekleyen) as { veri: { hatirlaticilarim: { adet: number } } }).veri.hatirlaticilarim.adet >= 1);
      const ay = await (await cagir("ay_ozeti", ids.admin, "admin", { sube: branch() })).text();
      assert.doesNotMatch(ay, /31111|31\.111|personel|"kira"|"genel"|Giderler =/i, "ay özeti kırılımı");
      const ayV = (JSON.parse(ay) as { veri: Record<string, unknown> }).veri;
      for (const k of ["ciroKdvHaric", "malMaliyeti", "toplamGider", "kar", "karMarjiYuzde"]) assert.ok(k in ayV, `ay özeti ${k}`);
      // Yıl kipi: ay ay yalnız ciro, toplam gider ve kâr (hesap ve kaynak metinleri yok)
      const yil = Number(today.slice(0, 4));
      const yilV = (JSON.parse(await (await cagir("ay_ozeti", ids.admin, "admin", { sube: branch(), yil })).text()) as { veri: Record<string, unknown> & { aylar: Record<string, unknown>[] } }).veri;
      assert.deepEqual(Object.keys(yilV).sort(), ["aylar", "kapsam", "not", "panelAdresi", "toplam", "yil"], "yıl özeti alanları (kapsam: scoped)");
      assert.equal(yilV.aylar.length, 12);
      for (const a of yilV.aylar) assert.deepEqual(Object.keys(a).filter((k) => !k.endsWith("Okunur")).sort(), ["ay", "ayAdi", "ciroKdvHaric", "kar", "toplamGider"]);
      const ara = await (await cagir("ara", ids.admin, "admin", { metin: "Avansas" })).text();
      assert.match(ara, /"ad":"Avansas"/, "arama tedarikçi adını verir");
      assert.doesNotMatch(ara, /1111|1\.111/, "aramada tutar yok");

      // Aynı veri Claude bağlantısı (MCP) ve panel asistanı yolunda: main'deki gibi adlar, tutarlar ve notlar
      const { TOOLS } = await import("../src/server/mcp/tools");
      const { withBranchScope, withBranchView, userBranchViewOf } = await import("../src/server/branch-scope");
      const { odemelerInput, ayOzetiInput, tedarikciOzetiInput, kasaRaporlariInput } = await import("../src/lib/mcp/schemas");
      const { todayFor, pendingFor } = await import("../src/server/assistant-reads");
      const prefs = await userBranchViewOf(ids.admin);
      const mcp = (ad: string, args: unknown) =>
        withBranchView(prefs, () => withBranchScope("hepsi", () => TOOLS.find((t) => t.name === ad)!.run(args as never, { base: "http://localhost:3111", now: new Date() })));
      const mOdeme = JSON.stringify(await mcp("odemeler", odemelerInput.parse({ aralik: "hafta", nakitPlani: true })));
      for (const o of sizintilar) {
        const baslik = o.branchId ? `${o.title} · Kirazlı` : o.title;
        assert.ok(mOdeme.includes(JSON.stringify(baslik)), `MCP odemeler ${baslik}`);
      }
      for (const n of ["Zeynep maaşı", "Ali Yıldız", "Avansas", "Süt Çiftliği"]) assert.ok(mOdeme.includes(n), `MCP odemeler ${n}`);
      assert.match(mOdeme, /12345/, "MCP SGK tutarı aynen");
      assert.match(mOdeme, /"notlar":\[/, "MCP nakit planı notları aynen");
      assert.doesNotMatch(mOdeme, /gizliKalem|eksiHaftaVar|bu kanalda/);
      const mTed = JSON.stringify(await mcp("tedarikci_ozeti", tedarikciOzetiInput.parse({})));
      assert.match(mTed, /"Ali Yıldız"/, "MCP tedarikçi özeti aynen");
      assert.match(mTed, /"Süt Çiftliği"/);
      assert.doesNotMatch(mTed, /gizliKalem/);
      const mKasa = (await mcp("kasa_raporlari", kasaRaporlariInput.parse({ baslangic: yesterday, bitis: yesterday }))) as { toplam: { gunIcindeCikan: number } };
      assert.equal(mKasa.toplam.gunIcindeCikan, 2_222, "MCP kasa çıkışı aynen");
      const mAy = (await mcp("ay_ozeti", ayOzetiInput.parse({ sube: branch() }))) as { hesap: string[]; gerceklesen: Record<string, unknown> | null };
      // Ayın 2'sinden sonra "dünkü" kasa raporu ayın ilk günü olmadığından ay kasa raporlarıyla kapsanmaz (gerceklesen null,
      // gider yok): hesap satırı çıkmayabilir. Kanalın aynen verdiği yapı denetlenir; satır varsa boş değildir
      assert.ok(Array.isArray(mAy.hesap) && (mAy.hesap.length > 0 || mAy.gerceklesen === null), "MCP ay özeti hesap satırları aynen");
      if (mAy.gerceklesen) assert.equal("personel" in mAy.gerceklesen, true);
      const mYil = (await mcp("ay_ozeti", ayOzetiInput.parse({ sube: branch(), yil }))) as { hesap: string[]; kaynak: string[]; aylar: Record<string, unknown>[] };
      assert.ok(mYil.hesap.length > 0 && mYil.kaynak.length > 0, "MCP yıl özeti hesap ve kaynak aynen");
      assert.ok("gider" in mYil.aylar[0] && "ciroGirildi" in mYil.aylar[0], "MCP yıl özeti ay alanları aynen");
      const ben = { id: ids.admin, name: "Yönetici Ayşe", email: "", role: "admin", branchId: null } as never;
      const pBugun = JSON.stringify(await withBranchView(prefs, () => withBranchScope("hepsi", () => todayFor(ben))));
      assert.match(pBugun, /Not: Mehmet Kaya'ya 2\.500 TL avans verildi/, "panel asistanının Bugün'ü kasa notuyla aynen");
      assert.match(pBugun, /Ali Yıldız avans 2\.222/, "panel asistanının Bugün'ü kasa çıkışıyla aynen");
      assert.match(pBugun, /ödeme bugün \(/, "panel asistanının Ödemeler satırı tutarıyla aynen");
      assert.doesNotMatch(pBugun, /ayrıntı panelde/);
      const pBekleyen = await pendingFor(ben, async () => []);
      assert.ok(pBekleyen.reminders.some((r) => r.title === "Mehmet'e 3.000 ₺ avans"), "panel asistanının bekleyen işleri aynen");
    } finally {
      await db.delete(s.cashOuts).where(eq(s.cashOuts.id, cikis.id));
      await db
        .update(s.cashReports)
        .set({ note: null, cashOut: 0, cashOutNote: null, cashDiff: 0 })
        .where(and(eq(s.cashReports.date, yesterday), eq(s.cashReports.branchId, branch())));
      await db.delete(s.userReminders).where(eq(s.userReminders.id, kisisel.id));
      await db.delete(s.supplierEntries).where(eq(s.supplierEntries.id, borc.id));
      for (const r of eklenen) await db.delete(s.reminders).where(eq(s.reminders.id, r.id));
      for (const f of faturalar) await db.delete(s.invoices).where(eq(s.invoices.id, f.id));
      for (const k of kartlar) await db.delete(s.suppliers).where(eq(s.suppliers.id, k.id));
      for (const p of personeller) await db.delete(s.staff).where(eq(s.staff.id, p.id));
      await db.delete(s.branches).where(eq(s.branches.id, KIRAZLI));
    }
  });

  test("kişiye bağlı hatırlatıcının adı ve tutarı bu kanalın hiçbir aracında yok; günü kalır, olağan kira ve fatura aynen", async () => {
    await ayar(true);
    const ekle = await db
      .insert(s.reminders)
      .values([
        // Türü fatura seçilmiş kişi ödemesi: ad + tutarla okunan türlerden
        { title: "Selin avansı", kind: "fatura", amount: 13_579, dueDate: takvim, anchorDate: takvim, branchId: branch() },
        // Kira türünde ama personel kaleminin kendisi
        { title: "Selin Ak", kind: "kira", amount: 24_680, dueDate: takvim, anchorDate: takvim },
        { title: "Su faturası", kind: "fatura", amount: 975, dueDate: takvim, anchorDate: takvim },
      ])
      .returning({ id: s.reminders.id });
    const [kalem] = await db.insert(s.fixedExpenses).values({ section: "personel", name: "Selin Ak", amount: 24_680 }).returning({ id: s.fixedExpenses.id });
    try {
      for (const [uid, rol] of [
        [ids.admin, "admin"],
        [ids.manager, "manager"],
      ] as const)
        for (const arac of ["hatirlaticilar", "bekleyen_isler", "bugun_ozeti", "onaylar_bekleyen"]) {
          const res = await cagir(arac, uid, rol);
          const metin = await res.text();
          assert.equal(res.status, 200, `${rol} ${arac}: ${metin}`);
          assert.doesNotMatch(metin, /Selin|avans|13\.?579|24\.?680/i, `${rol} ${arac}`);
        }
      const veri = ((await (await cagir("hatirlaticilar", ids.admin, "admin")).json()) as { veri: { kiraVeFatura: { tur: string; ad: string; tutar: number | null; vade: string }[]; bilgi: string } }).veri;
      const gizli = veri.kiraVeFatura.filter((h) => h.ad === "Bir personel ödemesi, tutarı panelde");
      assert.deepEqual(gizli.map((h) => [h.tur, h.tutar, h.vade]).sort(), [["Fatura", null, takvim], ["Kira", null, takvim]]);
      assert.match(veri.bilgi, /2 personel ödemesinin/);
      for (const [ad, tutar] of [["Su faturası", 975], ["Birinci aidat", 1500]] as const) assert.ok(veri.kiraVeFatura.some((h) => h.ad.startsWith(ad) && h.tutar === tutar), ad);
    } finally {
      for (const r of ekle) await db.delete(s.reminders).where(eq(s.reminders.id, r.id));
      await db.delete(s.fixedExpenses).where(eq(s.fixedExpenses.id, kalem.id));
    }
  });

  test("müdür: kendi şubesinin vardiyası ve kasa raporu; öteki şubenin kaydı yanıtta yok", async () => {
    await ayar(true);
    const vardiya = await (await cagir("vardiya", ids.manager, "manager", {})).text();
    assert.match(vardiya, /Personel Efe/);
    assert.doesNotMatch(vardiya, /Personel Deniz/, "öteki şubenin vardiyası");
    const kasa = await cagir("kasa_raporlari", ids.manager, "manager", { baslangic: yesterday, bitis: yesterday });
    const text = await kasa.text();
    assert.equal(kasa.status, 200, text);
    assert.match(text, /1234\.5/);
    assert.doesNotMatch(text, /98765/, "öteki şubenin kasa raporu");
  });

  test("daraltılmış kapsam: kişinin 'firma' tercihi okumayı öteki şubeye açmaz; gorunum girdisi 403", async () => {
    await ayar(true);
    await db.update(s.users).set({ branchView: { odemeler: "firma", ortak_gider: "firma", tedarikciler: "firma", nakit: "firma" } }).where(eq(s.users.id, ids.admin));
    const warn = console.warn;
    console.warn = () => {};
    try {
      const res = await cagir("kasa_raporlari", ids.admin, "admin", { baslangic: yesterday, bitis: yesterday }, { kapsam: [branch()] });
      const text = await res.text();
      assert.equal(res.status, 200, text);
      assert.match(text, /1234\.5/);
      assert.doesNotMatch(text, /98765/, "öteki şubenin kasa raporu");
      const firma = await cagir("kasa_raporlari", ids.admin, "admin", { baslangic: yesterday, bitis: yesterday, gorunum: "firma" }, { kapsam: [branch()] });
      assert.equal(firma.status, 403);
      // "hepsi" kapsamında bütün şubeler (yönetici panelde de görür)
      assert.match(await (await cagir("kasa_raporlari", ids.admin, "admin", { baslangic: yesterday, bitis: yesterday })).text(), /98765/);
    } finally {
      console.warn = warn;
      await db.update(s.users).set({ branchView: {} }).where(eq(s.users.id, ids.admin));
    }
  });
});
