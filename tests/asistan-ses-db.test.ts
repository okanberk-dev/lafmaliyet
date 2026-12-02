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
import { addDays } from "../src/lib/reminders";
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
      { title: "Zeynep maaşı", kind: "maas", amount: 28000, dueDate: today, anchorDate: today, repeat: "monthly" },
      { title: "Birinci aidat", kind: "kira", amount: 1500, dueDate: today, anchorDate: today, branchId: branch },
      { title: "Ikinci aidat", kind: "kira", amount: 2500, dueDate: today, anchorDate: today, branchId: otherBranch },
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

  const ayar = (enabled: boolean) =>
    db
      .insert(s.integrationState)
      .values({ key: "asistan.settings", value: { enabled } })
      .onConflictDoUpdate({ target: s.integrationState.key, set: { value: { enabled } } });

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
      await yasak(await cagir("bugun_ozeti", ids.accountant, "accountant"), "muhasebeci Bugün");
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
    assert.equal((await cagir("kasa_raporlari", ids.accountant, "accountant", { baslangic: today, bitis: today })).status, 200);
    assert.equal((await cagir("menu_durumu", ids.admin, "admin")).status, 200);
    assert.equal((await count())[0].n, before);
  });

  test("maaş: odemeler (muhasebeci, yönetici) ve Bugün'ün Ödemeler satırı kişi adını ve tutarı göndermez; aidat (kira) görünür", async () => {
    await ayar(true);
    for (const [uid, rol] of [
      [ids.accountant, "accountant"],
      [ids.admin, "admin"],
    ] as const) {
      const res = await cagir("odemeler", uid, rol, { aralik: "hafta" });
      const text = await res.text();
      assert.equal(res.status, 200, `${rol}: ${text}`);
      assert.doesNotMatch(text, /Zeynep|28000|28\.000/, `${rol} odemeler maaşı taşımamalı`);
      assert.match(text, /Birinci aidat/, `${rol} öteki ödemeler aynen`);
      const body = JSON.parse(text) as { veri: { gizliKalem?: { adet: number; not: string } } };
      assert.equal(body.veri.gizliKalem?.adet, 1, `${rol} gizlenen maaş sayısı`);
      assert.equal(body.veri.gizliKalem?.not, "1 kalem bu kanalda gösterilmez (panelde görünür).");
    }
    const bugun = await cagir("bugun_ozeti", ids.admin, "admin");
    const text = await bugun.text();
    assert.equal(bugun.status, 200, text);
    assert.doesNotMatch(text, /Zeynep|28000|28\.000/, "Bugün maaşı taşımamalı");
    // Maaş kalemi listede ve toplamda yok, yalnız sayı (iki aidat: 1.500 + 2.500)
    assert.match(text, /2 ödeme bugün \(4\.000 ₺\): Birinci aidat/);
    assert.match(text, /1 kalem bu kanalda gösterilmez \(panelde görünür\)\./);
  });

  test("izin listesi: önceki turların sızıntıları asistan kanalında adsız ve tutarsız; Paraşüt faturaları ve Tür=Kira / Fatura görünür ('Tümü'de şube etiketiyle); MCP ve panel asistanı aynen", async () => {
    await ayar(true);
    const soon = addDays(today, 2);
    // "Tümü"de başlığa eklenen şube etiketi bir personelin adına benziyor ("Kirazlı"): kural ham başlığa bakar
    const KIRAZLI = "kirazli";
    await db.insert(s.branches).values({ ...DEFAULT_BRANCHES[1], id: KIRAZLI, name: "Kirazlı", sortOrder: 9 });
    // Şubenin tek tam zamanlı personeli, öteki şubenin personeli (tedarikçi adıyla aynı tam ad) ve Kiraz Demir
    const personeller = await db
      .insert(s.staff)
      .values([
        { name: "Mehmet Kaya", netSalary: 31_111, branchId: branch() },
        { name: "Ali Yıldız", netSalary: 30_303, branchId: other() },
        { name: "Kiraz Demir", netSalary: 29_292, branchId: other(), active: false },
      ])
      .returning({ id: s.staff.id });
    type Hatirlatici = { title: string; kind: "odeme" | "vergi" | "kira" | "maas" | "fatura" | "diger"; amount: number; note?: string; branchId?: string };
    const sizintilar: Hatirlatici[] = [
      { title: "Ahmet maaş + SGK", kind: "odeme", amount: 41_234 },
      { title: "Zeynep haftalık ücret", kind: "odeme", amount: 7_321 },
      { title: "Ayşe ikramiye", kind: "odeme", amount: 5_432 },
      { title: "Mehmet'e 3.000 ₺", kind: "odeme", amount: 3_000 },
      { title: "Barista", kind: "maas", amount: 27_777 },
      { title: "Kasiyer", kind: "maas", amount: 26_543 },
      { title: "Garson haftalığı", kind: "odeme", amount: 6_789 },
      { title: "Kıdem ödemesi (Ayşe)", kind: "odeme", amount: 54_321 },
      { title: "SGK 12.345 ₺ Kasım", kind: "vergi", amount: 12_345 },
      { title: "Muhtasar ve stopaj", kind: "vergi", amount: 3_456 },
      // Dördüncü doğrulama: Tür=Ödeme / Diğer, ekranın başlık sezgisi kira, su, telefon, internet çıkarıyor
      { title: "Kiraz haftalığı", kind: "odeme", amount: 8_801 },
      { title: "Kiraz Demir", kind: "odeme", amount: 8_802 },
      { title: "Kiraz - kıdem", kind: "odeme", amount: 8_803 },
      { title: "Su yevmiye", kind: "odeme", amount: 8_804 },
      { title: "Ayşe telefon parası", kind: "odeme", amount: 8_805 },
      { title: "Ayşe internet desteği", kind: "diger", amount: 8_806 },
      { title: "Garson haftalığı", kind: "odeme", amount: 8_807, branchId: KIRAZLI },
      // Tür=Ödeme / Diğer işletme gideri de yalnız sayı
      { title: "Elektrik", kind: "odeme", amount: 8_808 },
      { title: "İnternet aboneliği", kind: "diger", amount: 8_809 },
      { title: "Aidat", kind: "odeme", amount: 8_810 },
      // Tür=Fatura / Kira ama ham başlıkta ya da notta personelin tam adı, ya da maaş kökü
      { title: "Elektrik Mehmet Kaya", kind: "fatura", amount: 8_811 },
      { title: "Telefon avansı", kind: "fatura", amount: 8_812 },
      { title: "Kira avansı", kind: "kira", amount: 8_813 },
      { title: "Doğalgaz", kind: "fatura", amount: 8_814, note: "Kaya Mehmet evi" },
      { title: "Telefon Demir Kiraz", kind: "fatura", amount: 8_815, branchId: KIRAZLI },
    ];
    const isletme: Hatirlatici[] = [
      { title: "Dükkan kirası", kind: "kira", amount: 20_202 },
      { title: "Elektrik", kind: "fatura", amount: 3_131 },
      // Hazır "Abonelik" şablonu Tür=Fatura yazar
      { title: "Spotify", kind: "fatura", amount: 606 },
      // "Tümü"de "Depo kirası · Kirazlı"
      { title: "Depo kirası", kind: "kira", amount: 20_404, branchId: KIRAZLI },
    ];
    const eklenen = await db
      .insert(s.reminders)
      .values([...sizintilar, ...isletme].map((o) => ({ ...o, dueDate: soon, anchorDate: soon })))
      .returning({ id: s.reminders.id });
    // Tedarikçi kartları: Paraşüt faturası olanlar, personel tam adlı kart, elle girilen faturanın kartı, faturasız borçlu kart
    const kartlar = await db
      .insert(s.suppliers)
      .values(["Avansas", "Kaya Un Değirmeni", "Kargo", "Ali Yıldız", "Elle Girilen Ltd", "Süt Çiftliği"].map((name) => ({ name, key: supplierMatchKey(name) })))
      .returning({ id: s.suppliers.id, name: s.suppliers.name });
    const faturalar = await db
      .insert(s.invoices)
      .values(
        [
          { supplier: "Avansas", payable: 1_111, source: "parasut" },
          { supplier: "Kaya Un Değirmeni", payable: 12_340, source: "parasut" },
          { supplier: "Kargo", payable: 450, source: "parasut" },
          { supplier: "Ali Yıldız", payable: 17_171, source: "parasut" },
          { supplier: "Elle Girilen Ltd", payable: 1_357, source: "manual" },
          { supplier: "Kartsız Tedarik", payable: 2_469, source: "parasut" },
        ].map((f) => ({ ...f, source: f.source as "parasut" | "manual", amount: f.payable, date: today, dueDate: soon, category: "Mal alışı", unpaid: true })),
      )
      .returning({ id: s.invoices.id });
    const sut = kartlar.find((k) => k.name === "Süt Çiftliği")!;
    const [borc] = await db
      .insert(s.supplierEntries)
      .values({ supplierId: sut.id, kind: "borc", date: today, dueDate: soon, amount: 4_321, description: "Kasım maaşı", costMode: "devir", createdByName: "Test" })
      .returning({ id: s.supplierEntries.id });
    const [kisisel] = await db
      .insert(s.userReminders)
      .values({ userId: ids.admin, title: "Mehmet'e 3.000 ₺ avans", dueDate: today, anchorDate: today })
      .returning({ id: s.userReminders.id });
    const ADLAR =
      /Ahmet|Zeynep|Ayşe|Mehmet'e|Barista|Kasiyer|Garson|Kıdem|kıdem|SGK|Muhtasar|Ali Yıldız|Elle Girilen|Kartsız|Süt Çiftliği|Kasım maaşı|avans|Kiraz haftal|Kiraz Demir|Demir Kiraz|Kiraz - |yevmiye|İnternet|Aidat|Elektrik Mehmet|Kaya Mehmet|Doğalgaz/;
    const TUTARLAR =
      /41234|41\.234|7321|7\.321|5432|5\.432|3\.000|27777|27\.777|26543|26\.543|6789|6\.789|54321|54\.321|12345|12\.345|3456|3\.456|17171|17\.171|1357|1\.357|2469|2\.469|4321|4\.321|31111|31\.111|29292|29\.292|88[01]\d|8\.8[01]\d/;
    const GORUNUR = ["Avansas", "Kaya Un Değirmeni", "Kargo", "Dükkan kirası", "Elektrik", "Spotify", "Depo kirası · Kirazlı"];
    try {
      // Asistan kanalı
      const odeme = await (await cagir("odemeler", ids.accountant, "accountant", { aralik: "hafta", nakitPlani: true })).text();
      assert.doesNotMatch(odeme, ADLAR, "odemeler adı taşımamalı");
      assert.doesNotMatch(odeme, TUTARLAR, "odemeler tutarı taşımamalı");
      const ob = JSON.parse(odeme) as {
        veri: { gizliKalem?: { adet: number }; nakitPlani?: Record<string, unknown> | null; kalemler: { baslik: string; tutar: number | null }[] };
      };
      // Sızıntılar + Zeynep maaşı + Ali Yıldız, elle girilen ve kartsız fatura + faturasız borç
      assert.equal(ob.veri.gizliKalem?.adet, sizintilar.length + 1 + 3 + 1);
      for (const g of GORUNUR) assert.ok(ob.veri.kalemler.some((k) => k.baslik === g && k.tutar !== null), `görünür: ${g}`);
      if (ob.veri.nakitPlani) assert.deepEqual(Object.keys(ob.veri.nakitPlani).sort(), ["eksiHaftaVar", "haftalar", "not"]);
      const ted = await (await cagir("tedarikci_ozeti", ids.accountant, "accountant", {})).text();
      assert.doesNotMatch(ted, /Ali Yıldız|Elle Girilen|Süt Çiftliği|17171|17\.171|4321|4\.321/, "tedarikci_ozeti");
      for (const g of ["Avansas", "Kaya Un Değirmeni", "Kargo", "Kartsız Tedarik"]) assert.ok(ted.includes(`"ad":${JSON.stringify(g)}`), `tedarikçi görünür: ${g}`);
      assert.equal((JSON.parse(ted) as { veri: { gizliKalem?: { adet: number } } }).veri.gizliKalem?.adet, 3);
      const bugun = await (await cagir("bugun_ozeti", ids.admin, "admin")).text();
      assert.doesNotMatch(bugun, ADLAR, "Bugün adı taşımamalı");
      assert.doesNotMatch(bugun, TUTARLAR, "Bugün tutarı taşımamalı");
      assert.match(bugun, /kalem bu kanalda gösterilmez \(panelde görünür\)/);
      const bekleyen = await (await cagir("bekleyen_isler", ids.admin, "admin")).text();
      assert.doesNotMatch(bekleyen, /Mehmet|3\.000|avans/, "kişinin hatırlatıcısı");
      assert.ok((JSON.parse(bekleyen) as { veri: { hatirlaticilarim: { adet: number } } }).veri.hatirlaticilarim.adet >= 1);
      // Ay özeti şubede (tek tam zamanlı personel): yalnız izinli alanlar
      const ay = await (await cagir("ay_ozeti", ids.accountant, "accountant", { sube: branch() })).text();
      assert.doesNotMatch(ay, /31111|31\.111|personel|"kira"|"genel"|Giderler =/i, "ay özeti kırılımı");
      const ayV = (JSON.parse(ay) as { veri: Record<string, unknown> }).veri;
      for (const k of ["ciroKdvHaric", "malMaliyeti", "toplamGider", "kar", "karMarjiYuzde"]) assert.ok(k in ayV, `ay özeti ${k}`);

      // Aynı veri Claude bağlantısı (MCP) ve panel asistanı yolunda: izin listesi yok, adlar ve tutarlar main'deki gibi
      const { TOOLS } = await import("../src/server/mcp/tools");
      const { withBranchScope, withBranchView, userBranchViewOf } = await import("../src/server/branch-scope");
      const { odemelerInput, ayOzetiInput, tedarikciOzetiInput } = await import("../src/lib/mcp/schemas");
      const { todayFor, pendingFor } = await import("../src/server/assistant-reads");
      const prefs = await userBranchViewOf(ids.admin);
      const mcp = (ad: string, args: unknown) =>
        withBranchView(prefs, () => withBranchScope("hepsi", () => TOOLS.find((t) => t.name === ad)!.run(args as never, { base: "http://localhost:3111", now: new Date() })));
      const mOdeme = JSON.stringify(await mcp("odemeler", odemelerInput.parse({ aralik: "hafta", nakitPlani: true })));
      for (const o of sizintilar) {
        const baslik = o.branchId ? `${o.title} · Kirazlı` : o.title;
        assert.ok(mOdeme.includes(JSON.stringify(baslik)), `MCP odemeler ${baslik}`);
      }
      for (const n of ["Zeynep maaşı", "Ali Yıldız", "Elle Girilen Ltd", "Kartsız Tedarik", "Süt Çiftliği"]) assert.ok(mOdeme.includes(n), `MCP odemeler ${n}`);
      assert.match(mOdeme, /12345/, "MCP SGK tutarı aynen");
      assert.match(mOdeme, /"notlar":\[/, "MCP nakit planı notları aynen");
      assert.doesNotMatch(mOdeme, /gizliKalem|eksiHaftaVar/);
      const mTed = JSON.stringify(await mcp("tedarikci_ozeti", tedarikciOzetiInput.parse({})));
      assert.match(mTed, /"Ali Yıldız"/, "MCP tedarikçi özeti aynen");
      assert.match(mTed, /"Süt Çiftliği"/);
      assert.doesNotMatch(mTed, /gizliKalem/);
      const mAy = (await mcp("ay_ozeti", ayOzetiInput.parse({ sube: branch() }))) as { hesap: string[]; gerceklesen: Record<string, unknown> | null };
      assert.ok(mAy.hesap.length > 0, "MCP ay özeti hesap satırları aynen");
      if (mAy.gerceklesen) assert.equal("personel" in mAy.gerceklesen, true);
      const ben = { id: ids.admin, name: "Yönetici Ayşe", email: "", role: "admin", branchId: null } as never;
      const pBugun = JSON.stringify(await withBranchView(prefs, () => withBranchScope("hepsi", () => todayFor(ben))));
      // Panel asistanında maaşın tutarı toplamda (28.000 + 1.500 + 2.500), not yok
      assert.match(pBugun, /3 ödeme bugün \(32\.000\s₺\)/, "panel asistanının Bugün'ü aynen");
      assert.doesNotMatch(pBugun, /bu kanalda gösterilmez/);
      const pBekleyen = await pendingFor(ben, async () => []);
      assert.ok(pBekleyen.reminders.some((r) => r.title === "Mehmet'e 3.000 ₺ avans"), "panel asistanının bekleyen işleri aynen");
    } finally {
      await db.delete(s.userReminders).where(eq(s.userReminders.id, kisisel.id));
      await db.delete(s.supplierEntries).where(eq(s.supplierEntries.id, borc.id));
      for (const r of eklenen) await db.delete(s.reminders).where(eq(s.reminders.id, r.id));
      for (const f of faturalar) await db.delete(s.invoices).where(eq(s.invoices.id, f.id));
      for (const k of kartlar) await db.delete(s.suppliers).where(eq(s.suppliers.id, k.id));
      for (const p of personeller) await db.delete(s.staff).where(eq(s.staff.id, p.id));
      await db.delete(s.branches).where(eq(s.branches.id, KIRAZLI));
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

  test("daraltılmış kapsam: kişinin 'firma' tercihi okumayı öteki şubeye açmaz; gorunum 'firma' 403", async () => {
    await ayar(true);
    await db.update(s.users).set({ branchView: { odemeler: "firma", ortak_gider: "firma", tedarikciler: "firma" } }).where(eq(s.users.id, ids.admin));
    const warn = console.warn;
    console.warn = () => {};
    try {
      const res = await cagir("odemeler", ids.admin, "admin", { aralik: "hafta" }, { kapsam: [branch()] });
      const text = await res.text();
      assert.equal(res.status, 200, text);
      assert.match(text, /Birinci aidat/);
      assert.doesNotMatch(text, /Ikinci aidat/, "öteki şubenin ödemesi");
      const firma = await cagir("odemeler", ids.admin, "admin", { gorunum: "firma" }, { kapsam: [branch()] });
      assert.equal(firma.status, 403);
      // "hepsi" kapsamında bütün şubeler (yönetici panelde de görür)
      assert.match(await (await cagir("odemeler", ids.admin, "admin", { aralik: "hafta" })).text(), /Ikinci aidat/);
    } finally {
      console.warn = warn;
      await db.update(s.users).set({ branchView: {} }).where(eq(s.users.id, ids.admin));
    }
  });
});
