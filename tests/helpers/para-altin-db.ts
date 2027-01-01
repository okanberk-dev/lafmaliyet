// Para altın testlerinin veritabanı kurulumu ve çıktı kataloğu (tests/para-altin-db.test.ts ve iki Kenya dosyası paylaşır;
// plan: AsilPOS deposunun docs/09-KENYA-PERAKENDE.md §5.1 P1).
//
// Kurulum: geçici veritabanı, migration'lar, başlangıç verisi (scripts/seed.ts) ve şube ayrımı tohumu
// (tests/helpers/sube-ayrimi-tohum.ts: Tuzla ve Marina'nın her tablodaki ayrı kaydı), üstüne bu testin eki: sabah e-postası
// alıcıları (işletme geneli, [tuzla, marina], yalnız tuzla, kapalı şube), kapalı (pasif) şube, kasa raporu e-postasının
// alıcıları, şubesiz personel. Saat sabit: Date 25 Kasım 2026 09:30 (İstanbul) olarak donar (node:test mock.timers;
// zamanlayıcılar gerçek). Veritabanının kendi saatiyle (DEFAULT now()) yazılan damgalar kurulumdan sonra sabit bir ana
// çekilir (kimliği olan tabloda kimlik saniyesi eklenerek: tablo içi sıra korunur). Kimlikler boş veritabanında sırayla.
//
// Katalog: her çıktı üretim fonksiyonunun kendisidir (kopya mantık yok). Şube seçimi gerçek oturum ve seçici çereziyle
// (src/server/auth/dal.ts, çerez taklit), ayrıca withBranchScope ile (sayfanın verdiği kapsam). Çıktılar sırayla okunur:
// yalnız okuyanlar önce, gönderenler (e-postalar) en sonda: gönderim günlüğe yazar, sonra okunan çıktıyı değiştirmesin.

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mock } from "node:test";

import { and, eq, sql } from "drizzle-orm";
import ExcelJS from "exceljs";
import postgres from "postgres";

import { ALL_BRANCHES, BRANCH_COOKIE } from "../../src/lib/branches";
import type { DB } from "../../src/server/db";
import * as s from "../../src/server/db/schema";

import { kitapDokumu } from "./para-altin";
import { ortamiSabitle } from "./para-altin-ortam";
import { sabitSiraliVeritabani } from "./sabit-sira-db";
import { seedSubeAyrimi, type SubeTohum } from "./sube-ayrimi-tohum";

/** Sabit an: 25 Kasım 2026 Çarşamba 09:30 İstanbul (iş günü 25 Kasım; tohumun dünü 24, ayı Kasım) */
export const SIMDI = new Date("2026-11-25T09:30:00+03:00");
/** Zilin akşam bakışı: aynı gün 22:30 (kasa raporu bekleyen satırları) */
export const AKSAM = new Date("2026-11-25T22:30:00+03:00");
export const BUGUN = "2026-11-25";
/** Haftalık özetin anı: sonraki pazartesi 09:00 (geçen hafta 23–29 Kasım) */
export const PAZARTESI = new Date("2026-11-30T09:00:00+03:00");
/** Veritabanının kendi saatiyle yazılan damgaların çekildiği an */
const DAMGA = "2026-11-20 06:00:00+00";

/** Seçici kapsamları: Tuzla seçili, Marina seçili, Tümü */
export const KAPSAMLAR = ["tuzla", "marina", ALL_BRANCHES] as const;
export type Kapsam = (typeof KAPSAMLAR)[number];

/** Kenya şubesi (ülke KE, para birimi KES, etkin fiziksel): açılış kapısı eylemi reddeder, satır doğrudan yazılır */
export const KENYA = { id: "nairobi", name: "Nairobi", kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, sortOrder: 4, country: "KE", currency: "KES", businessType: "perakende" as const, locale: "en" as const, features: [] as string[] };
/** Kenya'nın işaretli tutarı: "Tümü"ye karıştığı yer bu sayıyla bulunur */
export const KENYA_TUTAR = 777_777;
export const KENYA_IZ = /(?<![\d.,])777[.,]?777(?![\d])/;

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

/** E-postanın altın dosyadaki biçimi (gönderen eklenmeden önceki alanlar) */
const altinEposta = ({ to, subject, html, text }: Ortam["giden"][number]) => ({ to, subject, html, text });

export interface Ortam {
  db: DB;
  seed: SubeTohum;
  ay: string;
  users: SubeTohum["users"] & { subesizPersonel: number };
  /** Yakalanan e-postalar (Resend'e giden gövde ve gönderen; altın dosyada gönderen yok: altinEposta) */
  giden: { from: string; to: string[]; subject: string; html: string; text: string }[];
  kapat: () => Promise<void>;
}

/** Kenya durumu: yok (Türkiye altını), şube var verisi yok, şube ve verisi var */
export type KenyaDurumu = "yok" | "verisiz" | "verili";

let jar = new Jar();

/** Veritabanını kurar; `kenya` verilirse Kenya şubesi (ve verisi) tohumdan sonra doğrudan yazılır */
export async function kur(serverUrl: string, dbName: string, kenya: KenyaDurumu): Promise<Ortam> {
  try {
    return await kurIc(serverUrl, dbName, kenya);
  } catch (e) {
    // Kurulum düşerse bağlantı açık kalıp koşu asılı kalmasın
    if (gercekFetch) globalThis.fetch = gercekFetch;
    await (await import("../../src/server/db")).getDb().$client.end().catch(() => {});
    const admin = postgres(serverUrl, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`).catch(() => {});
    await admin.end();
    mock.timers.reset();
    throw e;
  }
}

let gercekFetch: typeof fetch | null = null;

async function kurIc(serverUrl: string, dbName: string, kenya: KenyaDurumu): Promise<Ortam> {
  mock.timers.enable({ apis: ["Date"], now: SIMDI.getTime() });
  const admin = postgres(serverUrl, { max: 1, onnotice: () => {} });
  await admin.unsafe(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  // Sıralama kuralı sabit (CI'ın Postgres'i en_US, yerelinki C.UTF-8, bulut kabınınki ICU ile kurulu olabilir): metin
  // sıralaması her yerde aynı (sağlayıcı libc; tests/helpers/sabit-sira-db.ts)
  await sabitSiraliVeritabani(admin, dbName);
  const url = new URL(serverUrl);
  url.pathname = `/${dbName}`;
  // E-posta gönderilebilir görünür; Resend'e giden istek yakalanır (ağ yok)
  Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "para-altin-testi-icin-en-az-otuz-iki-karakterlik-anahtar", ADMIN_2FA_OPTIONAL: "1", RESEND_API_KEY: "re_test_para_altin" });
  // APP_URL, EMAIL_FROM, LAFFOGATO_URL, SITE_SALES_URL sabit (yerel ortam çıktıyı değiştirmesin; APP_URL modül yüklenirken okunur)
  ortamiSabitle();
  const giden: Ortam["giden"] = [];
  const realFetch = globalThis.fetch;
  gercekFetch = realFetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const u = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (u.startsWith("https://api.resend.com/")) {
      const body = JSON.parse(String(init?.body ?? "{}")) as { from: string; to: string[]; subject: string; html: string; text: string };
      giden.push({ from: body.from, to: body.to, subject: body.subject, html: body.html, text: body.text });
      return new Response(JSON.stringify({ id: `eposta-${giden.length}` }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    // Başka hiçbir dış istek gitmez (site, Paraşüt, AsilPOS): çıktı ağa bağlı olmasın
    throw new Error(`para altın testi: dış istek yok (${u})`);
  }) as typeof fetch;

  const require = createRequire(import.meta.url);
  const stub = (id: string, exports: unknown) => {
    const p = require.resolve(id);
    require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
  };
  stub("server-only", {});
  stub("next/headers", { cookies: async () => jar, headers: async () => new Headers() });
  stub("next/navigation", {
    redirect: (to: string) => {
      throw Object.assign(new Error("NEXT_REDIRECT"), { to });
    },
    notFound: () => {
      throw new Error("NEXT_NOT_FOUND");
    },
    unstable_rethrow: (e: unknown) => {
      if ((e as Error)?.message === "NEXT_REDIRECT" || (e as Error)?.message === "NEXT_NOT_FOUND") throw e;
    },
  });
  stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {} });
  const { runMigrations } = await import("../../scripts/migrate");
  await runMigrations(url.href);
  const { runSeed } = await import("../../scripts/seed");
  const log = console.log;
  console.log = () => {};
  try {
    await runSeed({ url: url.href, now: SIMDI });
  } finally {
    console.log = log;
  }
  const db = (await import("../../src/server/db")).getDb();
  const seed = await seedSubeAyrimi(db, BUGUN);

  // Bu testin eki: kapalı (pasif) şube, alıcılar, kasa raporu e-postası, şubesiz personel
  await db.insert(s.branches).values({ id: "kapali", name: "Kapalı Şube", kind: "fiziksel", posSource: "asilpos", active: false, sortOrder: 5 });
  await db.insert(s.notificationRecipients).values([
    { email: "isletme@ornek.com", name: "İşletme geneli", branchIds: [] },
    { email: "iki-sube@ornek.com", name: "Tuzla ve Marina", branchIds: ["tuzla", "marina"] },
    { email: "yalniz-tuzla@ornek.com", name: "Yalnız Tuzla", branchIds: ["tuzla"] },
    { email: "kapali-sube@ornek.com", name: "Kapalı şube", branchIds: ["kapali"] },
  ]);
  const { saveCashSettings } = await import("../../src/server/data/cash-reports");
  // Marina "Tuzla ile aynı" (varsayılan): iki şubenin raporu aynı listeye gider
  await saveCashSettings({ recipients: ["kasa@ornek.com"], emailEnabled: true }, "tuzla");
  // Fişsiz çıkış (zilin "Gün içinde çıkan … kasadan çıkan satırları …" metni): dünün raporlarında gün içinde çıkan,
  // kasadan çıkan satırlarından fazla
  await db.update(s.cashReports).set({ cashOut: 92_500, cashOutNote: "Tuzla buz ve süt" }).where(and(eq(s.cashReports.date, seed.d1), eq(s.cashReports.branchId, "tuzla")));
  await db.update(s.cashReports).set({ cashOut: 1_250 }).where(and(eq(s.cashReports.date, seed.d1), eq(s.cashReports.branchId, "marina")));
  // Marina'nın kasası AsilPOS (canlıdaki gibi): geçiş günü ayın başı; Tuzla ModPOS'ta (gün sonu e-postası Tuzla'da yok)
  const { putBranchSetting } = await import("../../src/server/branch-settings");
  const { ASILPOS_GROUP } = await import("../../src/lib/branch-settings/groups");
  await db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, "marina", { switchDay: "2026-11-01" }, "Para altın testi"));
  const [{ id: subesizPersonel }] = await db.insert(s.users).values({ name: "Şubesiz Personel", email: "subesiz@ornek.com", role: "staff", branchId: null, passwordHash: "x" }).returning({ id: s.users.id });

  if (kenya !== "yok") await db.insert(s.branches).values(KENYA);
  if (kenya === "verili") await kenyaVerisi(db, seed);
  await damgalariSabitle(db);

  return {
    db,
    seed,
    ay: seed.month,
    users: { ...seed.users, subesizPersonel },
    giden,
    kapat: async () => {
      globalThis.fetch = realFetch;
      await db?.$client.end();
      await admin.unsafe(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
      await admin.end();
      mock.timers.reset();
    },
  };
}

/**
 * Kenya şubesinin işaretli verisi (777.777 KES): kasa raporu, AsilPOS günü, ürün satışları, ay satırı, gider, kasadan
 * çıkan, zayi (777 adet), yatırım, personel (maaşı 777.777) ve avansı. Tuzla ve Marina'nın tohumuyla aynı günlerde (dün,
 * evvelsi gün) ve ayda
 */
async function kenyaVerisi(db: DB, seed: SubeTohum): Promise<void> {
  const T = KENYA_TUTAR;
  const b = KENYA.id;
  const prods = await db.select({ id: s.products.id }).from(s.products).orderBy(s.products.id).limit(3);
  const [{ id: cat }] = await db.select({ id: s.expenseCategories.id }).from(s.expenseCategories).orderBy(s.expenseCategories.id).limit(1);
  await db.insert(s.months).values({ month: seed.month, branchId: b, openDays: 7, posRevenue: T, note: "Nairobi ay notu" });
  await db.insert(s.salesLines).values({ month: seed.month, branchId: b, posName: "Nairobi Espresso", productId: prods[1].id, qty: 777, revenue: T, sortOrder: 1 });
  await db.insert(s.cashReports).values([
    { date: seed.d1, branchId: b, zNo: "777", receipts: 77, zTotal: T, cash: T, card: 0, mealCard: 0, openingCash: 7_777, countedCash: T + 7_777, submittedByName: "Nairobi Kasa", note: "Nairobi kasa notu" },
    { date: seed.d2, branchId: b, zNo: "776", receipts: 77, zTotal: T, cash: T, card: 0, mealCard: 0, openingCash: 7_777, countedCash: T + 7_777, submittedByName: "Nairobi Kasa" },
  ]);
  await db.insert(s.posDayReports).values({
    date: seed.d1,
    branchId: b,
    z: { zNo: 777, receipts: 77, zTotal: T, cash: T, card: 0, mealCard: 0, online: 0, other: 0, offRevenue: 0, discounts: 0, openingCash: 7_777, cashOut: 0, countedCash: null, handedOver: 0, cashDiff: null },
    payments: [],
    ikram: [],
    source: "asilpos",
  } as never);
  await db.insert(s.posDailySales).values({ date: seed.d1, branchId: b, posName: "Nairobi Espresso", productId: prods[1].id, qty: 777, revenue: T });
  await db.insert(s.expenseEntries).values({ date: seed.d1, categoryId: cat, amount: T, description: "Nairobi gideri", branchId: b });
  await db.insert(s.cashOuts).values({ date: seed.d1, branchId: b, amount: T, kind: "harcama", store: "Nairobi Market", description: "Nairobi süt", docType: "fatura", receiptNo: "N-1", createdByName: "Nairobi Kasa" });
  // Zayi (maliyeti reçeteden: 777 adet), yatırım, personel ve avansı (Tümü'ye karışan öteki tablolar)
  await db.insert(s.wasteEntries).values({ date: seed.d1, branchId: b, kind: "zayi", productId: prods[1].id, name: "Nairobi Espresso", qty: 777, unit: "adet", reason: "Nairobi döküldü", createdByName: "Nairobi Kasa" });
  await db.insert(s.investments).values({ name: "Nairobi yatırımı", amount: T, date: seed.d1, branchId: b });
  const [st] = await db.insert(s.staff).values({ name: "Nairobi Kasiyer", netSalary: T, branchId: b, startMonth: seed.month }).returning({ id: s.staff.id });
  await db.insert(s.staffAdvances).values({ staffId: st.id, date: seed.d1, kind: "avans", amount: T, note: "Nairobi avans", createdByName: "Ali Yönetici" });
}

/**
 * Veritabanının saatiyle (DEFAULT now()) yazılan damgalar sabit ana; kimliği olan tabloda kimlik saniyesi eklenir. Aynı
 * satırı her çağrıda aynı ana çeker: kurulumdan sonra veri ekleyen test (tests/helpers/para-altin-kenya.ts `hazirla`) yeniden
 * çağırır
 */
export async function damgalariSabitle(db: DB): Promise<void> {
  const cols = await db.execute<{ table_name: string; column_name: string; has_id: boolean }>(sql`
    select c.table_name, c.column_name,
      exists (select 1 from information_schema.columns i where i.table_schema = 'public' and i.table_name = c.table_name and i.column_name = 'id' and i.data_type in ('integer', 'bigint')) as has_id
    from information_schema.columns c
    join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
    where c.table_schema = 'public' and c.data_type like 'timestamp%' and c.column_default ilike '%now()%'
    order by c.table_name, c.column_name`);
  for (const c of cols) {
    const at = c.has_id ? sql`timestamptz ${sql.raw(`'${DAMGA}'`)} + make_interval(secs => ${sql.identifier("id")})` : sql`timestamptz ${sql.raw(`'${DAMGA}'`)}`;
    await db.execute(sql`update ${sql.identifier(c.table_name)} set ${sql.identifier(c.column_name)} = ${at}`);
  }
}

// ---------------------------------------------------------------- Oturum ve kapsam

/** Oturum (`kim`) ve seçicide `secim` (gerçek dal.ts, çerez taklit) */
export async function girisYap(o: Ortam, kim: number, secim: string): Promise<void> {
  const dal = await import("../../src/server/auth/dal");
  jar = new Jar();
  const [u] = await o.db.select().from(s.users).where(eq(s.users.id, kim));
  await dal.startSession(u);
  jar.set(BRANCH_COOKIE, secim);
}

/**
 * Aynı oturumun yeni isteği: çerezler aynı, çerez kabı yeni (sonraki gezinme ya da başka sekme; Next her istekte yeni kap
 * kurar, kaba bağlı bellekler boş başlar). `cerez` verilirse o çerezler yazılır (ör. başka sekmede seçici değişti)
 */
export function yeniIstek(cerez: Record<string, string> = {}): void {
  const yeni = new Jar();
  for (const [k, v] of jar.values) yeni.values.set(k, v);
  for (const [k, v] of Object.entries(cerez)) yeni.set(k, v);
  jar = yeni;
}

/** Yönetici, seçici `k`, sayfanın kapsamı `k` */
async function yoneticiOlarak<T>(o: Ortam, k: string, fn: () => Promise<T>): Promise<T> {
  await girisYap(o, o.users.admin, k);
  const scope = await import("../../src/server/branch-scope");
  return scope.withBranchScope(k, fn);
}

/** Hata da çıktıdır (ör. "Tümü"de şubeyi soran asistan aracı): metni saklanır */
async function hataDaCikti<T>(fn: () => Promise<T>): Promise<T | { hata: string }> {
  try {
    return await fn();
  } catch (e) {
    return { hata: e instanceof Error ? e.message : String(e) };
  }
}

/** Dışa aktarım dosyasının dökümü (tests/helpers/para-altin.ts kitapDokumu) */
async function kitapMetni(buf: ArrayBuffer): Promise<Record<string, unknown>> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  return kitapDokumu(wb);
}

// ---------------------------------------------------------------- Katalog

export interface Cikti {
  /** Dosya adı (tests/fixtures/para-altin/db/<ad>.json) */
  ad: string;
  /** Hangi madde (görev listesindeki numara) ve okuyan üretim fonksiyonu */
  ne: string;
  run: (o: Ortam) => Promise<unknown>;
  /** Seçiciden bağımsız, işletme geneli okur (haftalık özet, sayım ilerlemesi): "tuzla" anahtarı da firmanın çıktısıdır */
  firmaGeneli?: true;
  /**
   * Seçiciyle değil, Tuzla'nın ve Marina'nın sabit kullanıcısı ya da şubesiyle okur (gönderenler, şube personelinin zili):
   * kapsamdaCalistir okumaz
   */
  subeSabit?: true;
}

/**
 * Kataloğun okuduğu seçici kapsamları: varsayılan KAPSAMLAR (Türkiye altını ve Kenya denetimi bunu okur); kapsamdaCalistir
 * yalnız verilen kapsamı okutur (ör. Kenya seçili; tests/para-sizinti-gun-db.test.ts)
 */
let secili: readonly string[] = KAPSAMLAR;
/** Tek kapsam okunuyor (kapsamdaCalistir): seçicisiz okuma (MCP'nin `sube`siz çağrısı) yapılmaz */
const tekKapsam = () => secili !== KAPSAMLAR;

/** Üç kapsamda (Tuzla, Marina, Tümü) yönetici olarak */
const ucKapsam = (o: Ortam, fn: (k: string) => Promise<unknown>) =>
  (async () => {
    const out: Record<string, unknown> = {};
    for (const k of secili) out[k] = await yoneticiOlarak(o, k, () => hataDaCikti(() => fn(k)));
    return out;
  })();

const MCP_ARACLARI = (ay: string) =>
  [
    ["ay_ozeti", { ay }],
    ["ay_ozeti", { yil: 2026 }],
    ["urun_karliligi", { ay }],
    ["zam_etkisi", {}],
    ["tedarikci_ozeti", {}],
    ["odemeler", {}],
    ["odemeler", { nakitPlani: true }],
    ["kasa_raporlari", { baslangic: `${ay}-01`, bitis: BUGUN }],
    ["ara", { metin: "Latte" }],
  ] as const;

const ASISTAN_ARACLARI = (o: Ortam) =>
  [
    ["bugun_ozeti", {}],
    ["bekleyen_isler", {}],
    ["gun_sonu", { baslangic: o.seed.d1 }],
    ["gunluk_satislar", { baslangic: o.seed.d2, bitis: o.seed.d1 }],
    ["asilpos_durumu", {}],
    ["menu_durumu", {}],
    ["vardiya", {}],
    ["stok_tahmini", { hepsi: true }],
    ["stok_durumu", {}],
    ["ay_ozeti", { ay: o.ay }],
    ["odemeler", {}],
    ["tedarikci_ozeti", {}],
    ["kasa_raporlari", { baslangic: `${o.ay}-01`, bitis: BUGUN }],
    ["urun_karliligi", { ay: o.ay }],
  ] as const;

export const KATALOG: Cikti[] = [
  // 6. Motorun rakamları
  {
    ad: "motor-gelir-gider",
    ne: "6. Gelir-gider, net ciro, KDV hariç ciro, kâr, posNet (src/lib/calc/engine.ts; loadModel)",
    run: (o) =>
      ucKapsam(o, async () => {
        const { loadModel } = await import("../../src/server/data/dataset");
        const m = await loadModel();
        const ay = (a: string) => {
          const p = m.pnlMonth(a);
          return {
            ay: a,
            ciro: p.revenue,
            netCiro: p.revenueNet,
            toplamNetCiro: p.revenueTotalNet,
            hizmetCirosu: p.serviceRevenue,
            gider: p.expenses,
            malMaliyeti: p.cogs,
            alinan: p.purchases,
            kar: p.profit,
            bolumler: p.sections,
            subeKirilimi: p.byBranch,
            isletmeGeneli: { toplam: p.shared.total, parcalar: p.shared.parts, gizli: p.shared.hidden ?? null },
            posNet: m.posNet(a),
            hucreler: [...p.cells].map(([k, c]) => [k, c]),
          };
        };
        return ["2026-09", "2026-10", o.ay].map(ay);
      }),
  },
  // 8. Genel bakış içgörüleri, Bugün, şube karşılaştırma, kıyas, nakit planı
  {
    ad: "genel-bakis-icgoruler",
    ne: "8. loadIcgoruler (src/server/data/icgoruler.ts): Bugün'ün kısa hâli ve Genel bakış'ınki (modelle)",
    run: (o) =>
      ucKapsam(o, async () => {
        const { loadIcgoruler } = await import("../../src/server/data/icgoruler");
        const { loadModel } = await import("../../src/server/data/dataset");
        return { bugun: await loadIcgoruler({ now: SIMDI }), genelBakis: await loadIcgoruler({ model: await loadModel(), now: SIMDI }) };
      }),
  },
  {
    ad: "bugun",
    ne: "8. loadToday (src/server/data/today.ts): Tümü'nün toplamı ve şubeler",
    run: (o) =>
      ucKapsam(o, async () => {
        const { loadToday } = await import("../../src/server/data/today");
        const { getCurrentUser } = await import("../../src/server/auth/dal");
        return loadToday((await getCurrentUser())!);
      }),
  },
  { ad: "bugun-subelerde-gun", ne: "8. loadBranchDay (src/server/data/branch-day.ts)", run: (o) => ucKapsam(o, async () => (await import("../../src/server/data/branch-day")).loadBranchDay(SIMDI)) },
  { ad: "sube-karsilastirma", ne: "8. loadBranchCompare (src/server/data/sube-karsilastirma.ts)", run: (o) => ucKapsam(o, async () => (await import("../../src/server/data/sube-karsilastirma")).loadBranchCompare(o.ay, 3, SIMDI)) },
  { ad: "kiyas", ne: "8. loadKiyas (src/server/data/kiyas.ts)", run: (o) => ucKapsam(o, async () => (await import("../../src/server/data/kiyas")).loadKiyas(null, SIMDI)) },
  { ad: "nakit-plani", ne: "8. loadAreaCashPlan (src/server/data/cash-plan.ts)", run: (o) => ucKapsam(o, async (k) => (await import("../../src/server/data/cash-plan")).loadAreaCashPlan(k).then((p) => ({ view: p.view, flow: p.flow }))) },
  { ad: "gunluk-ciro", ne: "8. tillRows (src/server/data/cash-reports.ts)", run: (o) => ucKapsam(o, async () => (await import("../../src/server/data/cash-reports")).tillRows()) },
  // 8 (P4'ün listesi). İşçilik/ciro, kayıp önleme, personel avansı, sayım ilerlemesi, silme engelleri (costs.dataMonths)
  { ad: "iscilik-raporu", ne: "8. loadLaborReport (src/server/data/iscilik.ts): İşçilik/ciro, Tümü toplamı", run: (o) => ucKapsam(o, async () => (await import("../../src/server/data/iscilik")).loadLaborReport(o.ay, SIMDI)) },
  { ad: "kayip-onleme", ne: "8. loadLossSummary (src/server/data/kayip-onleme.ts): kayıp önleme, şube listesi", run: (o) => ucKapsam(o, async () => (await import("../../src/server/data/kayip-onleme")).loadLossSummary(o.ay, 3, SIMDI)) },
  { ad: "personel-avanslari", ne: "8. listAdvances (src/server/staff-advances.ts): avans sayfasının listesi (seçili kapsam)", run: (o) => ucKapsam(o, async (k) => (await import("../../src/server/staff-advances")).listAdvances(o.db, k)) },
  // Seçiciden bağımsız (sabah e-postası, ay sonu bildirimi, zil): her kapsamda aynı, "tuzla" anahtarı kapsam değil
  { ad: "sayim-ilerlemesi", firmaGeneli: true, ne: "8. countProgressByBranch (src/server/data/count-progress.ts): şube şube sayım ve açık şubeler", run: (o) => ucKapsam(o, async () => (await import("../../src/server/data/count-progress")).countProgressByBranch(o.ay)) },
  {
    ad: "silme-engelleri",
    ne: "8. staffDeleteBlockers ve fixedExpenseDeleteBlockers (src/server/data/data-months.ts dataMonths: kapanmış veri ayları), sayfaların verdiği listeyle",
    run: (o) =>
      ucKapsam(o, async () => {
        const { staffDeleteBlockers, fixedExpenseDeleteBlockers } = await import("../../src/server/actions/costs");
        const { loadModel } = await import("../../src/server/data/dataset");
        // Personel ve Giderler sayfası gibi: seçili kapsamın modelindeki kişiler ve sabit giderler (dataMonths ise firma geneli)
        const m = await loadModel();
        return { personel: await staffDeleteBlockers(m.staffList.map((x) => x.id)), sabitGider: await fixedExpenseDeleteBlockers(m.fixedList.map((f) => f.id)) };
      }),
  },
  // 7. Zil: sabah ve akşam, yönetici; akşam şubesiz personel ve şube personeli
  {
    ad: "zil-yonetici",
    ne: "7. loadPanelNotifications (src/server/bell/kasa.ts, ops.ts): yönetici, sabah ve akşam",
    run: async (o) => {
      const { loadPanelNotifications } = await import("../../src/server/actions/notifications");
      const out: Record<string, unknown> = {};
      for (const [an, t] of [
        ["sabah", SIMDI],
        ["aksam", AKSAM],
      ] as const) {
        mock.timers.setTime(t.getTime());
        try {
          for (const k of secili) {
            await girisYap(o, o.users.admin, k);
            out[`${an}:${k}`] = await loadPanelNotifications();
          }
        } finally {
          mock.timers.setTime(SIMDI.getTime());
        }
      }
      return out;
    },
  },
  {
    ad: "zil-personel",
    subeSabit: true,
    ne: "7. loadPanelNotifications: akşam, şubesiz personel (Tümü'de her kasanın satırı) ve şube personeli",
    run: async (o) => {
      const { loadPanelNotifications } = await import("../../src/server/actions/notifications");
      const out: Record<string, unknown> = {};
      mock.timers.setTime(AKSAM.getTime());
      try {
        for (const [kim, id, secim] of [
          ["subesiz:hepsi", o.users.subesizPersonel, ALL_BRANCHES],
          ["subesiz:tuzla", o.users.subesizPersonel, "tuzla"],
          ["tuzla-personeli", o.users.tuzlaStaff, "tuzla"],
          ["marina-personeli", o.users.marinaStaff, "marina"],
        ] as const) {
          await girisYap(o, id, secim);
          out[kim] = await loadPanelNotifications();
        }
      } finally {
        mock.timers.setTime(SIMDI.getTime());
      }
      return out;
    },
  },
  // 7. Zil, alt durum: Tuzla'nın dünkü raporunda sayım farkı (1.234 ₺ eksik), Marina'nın dünkü raporu yok. Tohumun
  // raporları tam ve farksız: kasa farkı ve "Dünkü kasa raporu girilmedi" satırları (bell/kasa.ts cashNotifications; Tümü'de
  // `many` listesiyle şube şube) yalnız burada oluşur. Değişiklik geçici: okumadan sonra raporlar eski hâline döner
  // (sonraki çıktılar tohumun raporlarını okur)
  {
    ad: "zil-kasa-farki",
    ne: "7. loadPanelNotifications: kasa farkı ve eksik rapor satırları (src/server/bell/kasa.ts), yönetici, sabah",
    run: async (o) => {
      const { loadPanelNotifications } = await import("../../src/server/actions/notifications");
      const rapor = async (b: string) => {
        const [r] = await o.db.select({ id: s.cashReports.id }).from(s.cashReports).where(and(eq(s.cashReports.date, o.seed.d1), eq(s.cashReports.branchId, b)));
        assert.ok(r, `${b}: dünkü kasa raporu tohumda yok`);
        return r.id;
      };
      const tuzla = await rapor("tuzla");
      const marina = await rapor("marina");
      // Ham SQL: updated_at ve revision değişmez (sürücünün $onUpdate'i yok); geri alma aynı sütunları eski değerine çeker
      await o.db.execute(sql`update cash_reports set counted_cash = counted_cash - 1234, cash_diff = cash_diff - 1234 where id = ${tuzla}`);
      await o.db.execute(sql`update cash_reports set date = '2020-01-01' where id = ${marina}`);
      const out: Record<string, unknown> = {};
      const oku = async (on: string) => {
        for (const k of secili) {
          await girisYap(o, o.users.admin, k);
          out[`${on}${k}`] = await loadPanelNotifications();
        }
      };
      let asilposGunu = false;
      try {
        // Marina AsilPOS'ta: gün sonu geldi, rapor yok ("Dünkü kasa sayılmadı · Marina")
        await oku("");
        // AsilPOS günü de yok: "Dünkü kasa raporu girilmedi · Marina"
        asilposGunu = (await o.db.execute(sql`update pos_day_reports set date = '2020-01-01' where date = ${o.seed.d1} and branch_id = 'marina' returning date`)).length > 0;
        assert.ok(asilposGunu, "marina: dünkü AsilPOS günü tohumda yok");
        await oku("girilmedi:");
      } finally {
        if (asilposGunu) await o.db.execute(sql`update pos_day_reports set date = ${o.seed.d1} where date = '2020-01-01' and branch_id = 'marina'`);
        await o.db.execute(sql`update cash_reports set counted_cash = counted_cash + 1234, cash_diff = cash_diff + 1234 where id = ${tuzla}`);
        await o.db.execute(sql`update cash_reports set date = ${o.seed.d1} where id = ${marina}`);
      }
      return out;
    },
  },
  // 4. MCP yanıtları: her araç, sube = tuzla, marina, hepsi
  {
    ad: "mcp-yanitlari",
    ne: "4. src/server/mcp/tools.ts (scoped) ve src/lib/mcp/answers/*",
    run: async (o) => {
      const { TOOLS } = await import("../../src/server/mcp/tools");
      const { fitOutput } = await import("../../src/lib/mcp/answers/common");
      const scope = await import("../../src/server/branch-scope");
      await girisYap(o, o.users.admin, ALL_BRANCHES);
      const prefs = await scope.userBranchViewOf(o.users.admin);
      const out: Record<string, unknown> = {};
      for (const [name, args] of MCP_ARACLARI(o.ay)) {
        // "ara" firma geneli (şube parametresi yok)
        for (const sube of name === "ara" ? (tekKapsam() ? [] : [undefined]) : [...(tekKapsam() ? [] : [undefined]), ...secili]) {
          const t = TOOLS.find((x) => x.name === name);
          assert.ok(t, `MCP aracı yok: ${name}`);
          const a = { ...args, ...(sube ? { sube } : {}) };
          // Yanıtın metni bağlantının ucundaki gibi (src/server/mcp/server.ts: fitOutput; hata da metniyle)
          out[`${name} ${JSON.stringify(a)}`] = await scope
            .withBranchView(prefs, () => (t.run as (a: unknown, c: unknown) => Promise<Record<string, unknown>>)(t.inputSchema.parse(a), { base: "https://panel.test", now: SIMDI }))
            .then((r) => fitOutput(r))
            .catch((e: unknown) => `HATA: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      return out;
    },
  },
  // 9. Asistan: okuma araçları ve işlem önizlemeleri
  {
    ad: "asistan-araclari",
    ne: "9. src/server/ai/assistant/read-tools.ts, stok-tools.ts (şube listeleri ve tutarlar)",
    run: (o) =>
      ucKapsam(o, async () => {
        const { ASSISTANT_TOOLS } = await import("../../src/server/ai/assistant/tools");
        const out: Record<string, unknown> = {};
        for (const [name, args] of ASISTAN_ARACLARI(o)) {
          const t = ASSISTANT_TOOLS.find((x) => x.name === name);
          assert.ok(t, `asistan aracı yok: ${name}`);
          out[`${name} ${JSON.stringify(args)}`] = await hataDaCikti(() => (t.run as (a: unknown, c: unknown) => Promise<unknown>)(t.inputSchema.parse(args), { base: "", now: SIMDI }));
        }
        return out;
      }),
  },
  {
    ad: "asistan-onizleme",
    ne: "9. src/server/assistant-ops/preview.ts: fiyat, kasadan çıkan, harcama (şube ve tutar metinleri)",
    run: (o) =>
      ucKapsam(o, async (k) => {
        const { PREVIEWS } = await import("../../src/server/assistant-ops/preview");
        const { OP_INPUTS } = await import("../../src/lib/assistant/op-specs");
        const { listBranches } = await import("../../src/server/branches");
        const branches = await listBranches();
        const ctx = { userId: o.users.admin, scope: k, branches, now: SIMDI };
        const [urun] = await o.db.select({ name: s.products.name, size: s.products.size }).from(s.products).where(sql`${s.products.price} > 0`).orderBy(s.products.id).limit(1);
        const kart = async (op: keyof typeof PREVIEWS, input: Record<string, unknown>) =>
          hataDaCikti(async () => (await PREVIEWS[op].preview((OP_INPUTS[op] as unknown as { parse: (v: unknown) => never }).parse(input), ctx)).card);
        return {
          fiyat: await kart("urun_fiyati_degistir", { urun: urun.name, boy: urun.size, yeniFiyat: 123.5 }),
          kasadanCikan: await kart("kasadan_cikan_ekle", { tur: "harcama", tutar: 250, yer: "Market", belge: "fis", harcamalaraYaz: false }),
          kasadanCikanTuzla: await kart("kasadan_cikan_ekle", { sube: "Tuzla", tur: "harcama", tutar: 250, yer: "Market", belge: "fis", harcamalaraYaz: false }),
          harcama: await kart("harcama_ekle", { kategori: "Temizlik", tutar: 480, tarih: o.seed.d1 }),
        };
      }),
  },
  {
    ad: "asistan-onizleme-para",
    ne: "9. src/server/assistant-ops/preview.ts: para geçen öteki önizlemeler (fatura, hatırlatıcı, tedarikçi ödemesi, hammadde fiyatı ve birim fiyatı tlUnit, zayi, mal girişi)",
    run: (o) =>
      ucKapsam(o, async (k) => {
        const { PREVIEWS } = await import("../../src/server/assistant-ops/preview");
        const { OP_INPUTS } = await import("../../src/lib/assistant/op-specs");
        const { listBranches } = await import("../../src/server/branches");
        const branches = await listBranches();
        const ctx = { userId: o.users.admin, scope: k, branches, now: SIMDI };
        const [urun] = await o.db.select({ name: s.products.name, size: s.products.size }).from(s.products).where(sql`${s.products.price} > 0`).orderBy(s.products.id).limit(1);
        // Birim fiyatı 1 ₺'nin altında kalan hammadde (paket ≥ 100 birim): tlUnit dört hane yazar
        const [ham] = await o.db
          .select({ name: s.ingredients.name })
          .from(s.ingredients)
          .where(sql`${s.ingredients.active} and ${s.ingredients.packageSize} >= 100 and ${s.ingredients.priceSource} <> 'water' and ${s.ingredients.packagePrice} > 0 and ${s.ingredients.packagePrice} <> 45.5`)
          .orderBy(s.ingredients.id)
          .limit(1);
        assert.ok(ham, "paketi 100 birimden büyük hammadde yok");
        const kart = async (op: keyof typeof PREVIEWS, input: Record<string, unknown>) =>
          hataDaCikti(async () => (await PREVIEWS[op].preview((OP_INPUTS[op] as unknown as { parse: (v: unknown) => never }).parse(input), ctx)).card);
        const tz = "TZMARK";
        return {
          faturaOdendiMarina: await kart("fatura_odendi", { tedarikci: "Marina Süt AŞ", durum: "odendi", odemeSekli: "havale" }),
          faturaOdendiTuzla: await kart("fatura_odendi", { tedarikci: `${tz} Gıda`, durum: "odeme_talep_edildi" }),
          hatirlaticiEkle: await kart("hatirlatici_ekle", { baslik: "Kira", tur: "kira", tutar: 12_500, ilkTarih: "2026-12-01", tekrar: "monthly" }),
          hatirlaticiEkleTuzla: await kart("hatirlatici_ekle", { baslik: "Kira", tur: "kira", tutar: 12_500.5, ilkTarih: "2026-12-01", tekrar: "monthly", sube: "Tuzla" }),
          hatirlaticiOdendiMarina: await kart("hatirlatici_odendi", { hatirlatici: "Marina Elektrik" }),
          hatirlaticiOdendiTuzla: await kart("hatirlatici_odendi", { hatirlatici: `${tz} Elektrik` }),
          tedarikciOdemesiMarina: await kart("tedarikci_odemesi_ekle", { tedarikci: "Marina Süt AŞ", tutar: 1_430, tarih: o.seed.d1, odemeSekli: "havale", dagitim: "otomatik" }),
          tedarikciOdemesiTuzla: await kart("tedarikci_odemesi_ekle", { tedarikci: `${tz} Gıda`, tutar: 1_234.56, tarih: o.seed.d1, odemeSekli: "elden", dagitim: "hesapta_beklesin" }),
          hammaddeFiyati: await kart("hammadde_fiyati_degistir", { hammadde: ham.name, paketFiyati: 45.5 }),
          zayiUrun: await kart("zayi_ikram_ekle", { tur: "zayi", urun: urun.name, boy: urun.size, miktar: 2, tarih: o.seed.d1 }),
          zayiUrunTuzla: await kart("zayi_ikram_ekle", { sube: "Tuzla", tur: "ikram", urun: urun.name, boy: urun.size, miktar: 2, tarih: o.seed.d1 }),
          zayiHammaddeMarina: await kart("zayi_ikram_ekle", { sube: "Marina", tur: "zayi", hammadde: ham.name, miktar: 0.5, tarih: o.seed.d1 }),
          malGirisi: await kart("mal_girisi_ekle", { hammadde: ham.name, miktar: 3, tarih: o.seed.d1 }),
          malGirisiTuzla: await kart("mal_girisi_ekle", { sube: "Tuzla", hammadde: ham.name, miktar: 3, tarih: o.seed.d1, tedarikci: `${tz} Gıda` }),
        };
      }),
  },
  // 9. Asistan, sürekli stok: dönem ve son mal girişleri (tutarKdvHaric). Mal girişleri geçici: okumadan sonra silinir
  // (tohumda elle stok kaydı yok; sonraki çıktılar onları görmesin)
  {
    ad: "asistan-stok",
    ne: "9. src/server/ai/assistant/stok-tools.ts: stok_donemi ve stok_hareketleri (Tuzla ve Marina'nın mal girişi, tutar KDV hariç)",
    run: async (o) => {
      const [ham] = await o.db.select({ id: s.ingredients.id }).from(s.ingredients).where(sql`${s.ingredients.active} and ${s.ingredients.packageSize} >= 100`).orderBy(s.ingredients.id).limit(1);
      const an = new Date(`${DAMGA.replace(" ", "T").replace("+00", "Z")}`);
      const eklenen = await o.db
        .insert(s.stockEntries)
        .values([
          { branchId: "tuzla", date: o.seed.d1, kind: "giris", ingredientId: ham.id, qty: 9_000, enteredQty: 9, enteredUnit: "KG", factor: 1_000, amount: 91_911.11, supplier: "TZMARK Gıda", createdByName: "TZMARK Can", createdAt: an },
          { branchId: "marina", date: o.seed.d1, kind: "giris", ingredientId: ham.id, qty: 2_000, enteredQty: 2, enteredUnit: "KG", factor: 1_000, amount: 412.5, supplier: "Marina Süt AŞ", createdByName: "Ayşe Marina", createdAt: an },
        ])
        .returning({ id: s.stockEntries.id });
      try {
        return await ucKapsam(o, async () => {
          const { ASSISTANT_TOOLS } = await import("../../src/server/ai/assistant/tools");
          const out: Record<string, unknown> = {};
          for (const [name, args] of [
            ["stok_donemi", {}],
            ["stok_donemi", { sube: "Tuzla" }],
            ["stok_donemi", { sube: "Marina" }],
            ["stok_hareketleri", {}],
            ["stok_hareketleri", { sube: "Tuzla" }],
            ["stok_hareketleri", { sube: "Marina" }],
          ] as const) {
            const t = ASSISTANT_TOOLS.find((x) => x.name === name);
            assert.ok(t, `asistan aracı yok: ${name}`);
            out[`${name} ${JSON.stringify(args)}`] = await hataDaCikti(() => (t.run as (a: unknown, c: unknown) => Promise<unknown>)(t.inputSchema.parse(args), { base: "", now: SIMDI }));
          }
          return out;
        });
      } finally {
        for (const e of eklenen) await o.db.delete(s.stockEntries).where(eq(s.stockEntries.id, e.id));
      }
    },
  },
  // 9. Muhasebe paketi
  {
    ad: "muhasebe-paketi",
    ne: "9. loadPackageData (src/server/muhasebe/paket.ts) ve packageSummary (src/lib/muhasebe/paket.ts)",
    run: (o) =>
      ucKapsam(o, async (k) => {
        const { loadPackageData } = await import("../../src/server/muhasebe/paket");
        const { buildPackageWorkbook, packageSummary } = await import("../../src/lib/muhasebe/paket");
        const d = await loadPackageData(o.ay, SIMDI, k);
        return { veri: d, ozet: packageSummary(d), kitap: kitapDokumu(buildPackageWorkbook(d)) };
      }),
  },
  // 5. Dışa aktarım: ?sube=tuzla, marina, verilmezse Tümü
  {
    ad: "disa-aktarim",
    ne: "5. src/app/api/export/route.ts (şube seçimi) ve workbook.ts",
    run: async (o) => {
      const { GET } = await import("../../src/app/api/export/route");
      const out: Record<string, unknown> = {};
      await girisYap(o, o.users.admin, ALL_BRANCHES);
      for (const k of secili) {
        const q = k === ALL_BRANCHES ? "" : `&sube=${k}`;
        const res = await GET({ nextUrl: new URL(`http://panel.test/api/export?ay=${o.ay}${q}`) } as never);
        assert.equal(res.status, 200, await res.clone().text().catch(() => ""));
        out[k] = { dosya: res.headers.get("Content-Disposition"), kitap: await kitapMetni(await res.arrayBuffer()) };
      }
      return out;
    },
  },
  // 3. Haftalık özet (işletme geneli: seçiciden bağımsız okur; üç kapsamda da aynı olmalı)
  {
    ad: "haftalik-ozet",
    firmaGeneli: true,
    ne: "3. buildWeekly (src/server/weekly/collect.ts, src/lib/weekly/items.ts) ve renderWeekly (weekly-template.ts)",
    run: (o) =>
      ucKapsam(o, async () => {
        const { buildWeekly } = await import("../../src/server/weekly/collect");
        const { renderWeekly } = await import("../../src/server/notify/weekly-template");
        // Pazartesi işi gibi: geçen hafta (23–29 Kasım) tohumun günlerini kapsar
        mock.timers.setTime(PAZARTESI.getTime());
        try {
          const { summary, allFailed } = await buildWeekly(PAZARTESI, { budgetMs: 60_000 });
          return { allFailed, summary, eposta: renderWeekly(summary, { today: summary.week.day }) };
        } finally {
          mock.timers.setTime(SIMDI.getTime());
        }
      }),
  },
  // 2. Sabah özeti: önizleme (seçicinin grubu). Alıcı gruplaması gerçek gönderimden okunur (sabah-ozeti-gonderim):
  // grupları kuran satırlar runReminderDigest'in içinde, burada kopyası yok
  {
    ad: "sabah-ozeti-gruplar",
    ne: "2. previewDigest (src/server/actions/reminders.ts: digestPreviewGroup, digestGroups ile firmanın grubu): seçicinin grubunun önizlemesi",
    run: async (o) => {
      const { previewDigest } = await import("../../src/server/actions/reminders");
      const out: Record<string, unknown> = {};
      for (const k of secili) {
        await girisYap(o, o.users.admin, k);
        out[`onizleme:${k}`] = await previewDigest();
      }
      return out;
    },
  },
  // ---- Gönderenler (günlüğe yazar): en sonda
  {
    ad: "sabah-ozeti-gonderim",
    subeSabit: true,
    ne: "2. runReminderDigest (src/server/notify/digest.ts: digestGroups ve çağıranı, digest-template.ts): hangi alıcı hangi şube kümesiyle hangi e-postayı alıyor",
    run: async (o) => {
      const { runReminderDigest } = await import("../../src/server/notify/digest");
      const bas = o.giden.length;
      const sonuc = await runReminderDigest("manual");
      const giden = o.giden.slice(bas);
      // Alıcı başına: aldığı e-posta (birlikte aldıkları, konu, HTML, düz metin) ya da null. Anahtar alıcının şube kümesiyle
      // ("alici:tuzla:…" yalnız Tuzla'nın alıcısı, "alici:tuzla+marina:…", "alici:isletme:…"): Kenya denetimi tek şube
      // alıcılarının e-postasını ayrıca karşılaştırır (tests/helpers/para-altin-kenya.ts trKapsami)
      const alicilar = await o.db.select({ email: s.notificationRecipients.email, branchIds: s.notificationRecipients.branchIds }).from(s.notificationRecipients).orderBy(s.notificationRecipients.id);
      const out: Record<string, unknown> = { sonuc, epostaSayisi: giden.length };
      for (const a of alicilar) {
        const aldigi = giden.filter((g) => g.to.includes(a.email));
        out[`alici:${a.branchIds.join("+") || "isletme"}:${a.email}`] = aldigi.length ? aldigi.map((g) => ({ birlikte: g.to, subject: g.subject, html: g.html, text: g.text })) : null;
      }
      const bilinen = new Set(alicilar.map((a) => a.email));
      out.listeDisi = giden.flatMap((g) => g.to).filter((e) => !bilinen.has(e));
      return out;
    },
  },
  {
    ad: "gun-sonu-eposta-elle",
    subeSabit: true,
    ne: "1. emailReport (src/server/cash/report-email.ts; cash-report-template.ts, cash-report.ts): elle girilmiş gün",
    run: async (o) => {
      const { emailReport } = await import("../../src/server/cash/report-email");
      const out: Record<string, unknown> = {};
      const rows = await o.db.select({ id: s.cashReports.id, date: s.cashReports.date, branchId: s.cashReports.branchId }).from(s.cashReports).where(eq(s.cashReports.date, o.seed.d1)).orderBy(s.cashReports.id);
      for (const r of rows.filter((x) => x.branchId === "tuzla" || x.branchId === "marina")) {
        const bas = o.giden.length;
        const sonuc = await emailReport(r.id, { site: Promise.resolve(null) });
        out[`${r.branchId}:${r.date}`] = { sonuc, epostalar: o.giden.slice(bas).map(altinEposta) };
      }
      return out;
    },
  },
  {
    ad: "gun-sonu-eposta-asilpos",
    subeSabit: true,
    ne: "1. sendDayEndEmail (src/server/asilpos/gun-sonu.ts; src/lib/asilpos/gun-sonu.ts renderDayEnd, gun-ayrinti.ts): AsilPOS günü",
    run: async (o) => {
      const { sendDayEndEmail } = await import("../../src/server/asilpos/gun-sonu");
      const out: Record<string, unknown> = {};
      for (const b of ["tuzla", "marina"]) {
        const bas = o.giden.length;
        const sonuc = await hataDaCikti(() => sendDayEndEmail(o.db, o.seed.d1, b, "human", SIMDI, { noPavoWait: true }));
        out[`${b}:${o.seed.d1}`] = { sonuc, epostalar: o.giden.slice(bas).map(altinEposta) };
      }
      return out;
    },
  },
];

/**
 * Seçiciye bağlı çıktılar yalnız `kapsam` seçiliyken (yönetici): işletme geneli ve sabit şubeli çıktılar okunmaz. Kenya
 * seçiliyken para sızıntısı taraması bununla (tests/para-sizinti-gun-db.test.ts); çıktının anahtarları kataloğunki gibi,
 * yalnız o kapsamla
 */
export async function kapsamdaCalistir(o: Ortam, kapsam: string): Promise<Map<string, unknown>> {
  const out = new Map<string, unknown>();
  const once = secili;
  secili = [kapsam];
  try {
    // Okunamayan çıktı da sonuçtur (ör. o kapsamda kapalı dışa aktarım): metni saklanır
    for (const c of KATALOG) if (!c.firmaGeneli && !c.subeSabit) out.set(c.ad, await hataDaCikti(() => c.run(o)));
  } finally {
    secili = once;
  }
  return out;
}

/** Bütün çıktılar sırayla (katalog sırası; gönderenler en sonda) */
export async function hepsiniOku(o: Ortam): Promise<Map<string, unknown>> {
  const out = new Map<string, unknown>();
  for (const c of KATALOG) out.set(c.ad, await c.run(o));
  return out;
}
