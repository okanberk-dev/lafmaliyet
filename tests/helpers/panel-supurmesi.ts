// Panelin süpürmesi (tests/yonetici-kapsami-sizinti-db.test.ts, tests/magaza-hesap-gorunurluk-db.test.ts): iki kafe ve iki yurt
// dışı mağazasıyla geçici bir veritabanı kurar, her şubeye "IZ-<şube>" izli kayıtlar yazar ve panelin sayfalarını istenen kişi
// olarak çizer (istemciye giden veri dahil). Çağıran sunucunun adresini verir; veritabanı `kapat` ile silinir. Parolalar çalışma
// anında üretilir.

import { randomBytes, randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import { createRequire } from "node:module";

import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { BRANCH_COOKIE, DEFAULT_BRANCHES } from "../../src/lib/branches";
import { businessDate } from "../../src/lib/cash-report";
import { kasaStokKey } from "../../src/lib/perakende/stok-kasa";
import { addDays, todayTR } from "../../src/lib/reminders";
import type { KapsamKisisi } from "../../src/lib/yonetici-kapsami";
import * as s from "../../src/server/db/schema";
import { agacMetni, ciz as htmlCiz, coz, istemciKancalari } from "./sunucu-cizimi";

const ASIL = "asil@ornek.com";
const SECRET = randomBytes(32).toString("hex");

export const SUBELER = ["tuzla", "marina", "nairobi", "mombasa"] as const;
export type Sube = (typeof SUBELER)[number];
export const MAGAZALAR = ["nairobi", "mombasa"] as const;
export const AD: Record<Sube, string> = { tuzla: "Tuzla", marina: "Marina", nairobi: "Nairobi", mombasa: "Mombasa" };

// "asil" ile "genel" aynı hesaptır: asıl yönetici, sayfa çizilirken ortam değişkeninin gösterdiği kişidir (fark yalnız bundan)
export type Kisi = "genel" | "n" | "l" | "t" | "ikiMagaza" | "magazaKanal" | "kanal" | "mudur" | "personel" | "magazaMuduru" | "magazaPersoneli" | "magazaHesabi" | "subesiz";
export const KISILER: Record<Kisi, { role: "admin" | "manager" | "staff"; email?: string; branchId: Sube | null; branchScoped: boolean; gorur: readonly Sube[] }> = {
  genel: { role: "admin", branchId: null, branchScoped: false, gorur: SUBELER },
  // Bütün Türk lirası şubeleri (işletme geneli de onun)
  n: { role: "admin", branchId: null, branchScoped: true, gorur: ["tuzla", "marina"] },
  // Tek yurt dışı mağazası
  l: { role: "admin", branchId: null, branchScoped: true, gorur: ["nairobi"] },
  // Tek kafe (işletme geneli onun değil)
  t: { role: "admin", branchId: null, branchScoped: true, gorur: ["tuzla"] },
  // Kafesi olmayan kümeler: iki mağaza, mağaza ile online kanal, yalnız online kanal
  ikiMagaza: { role: "admin", branchId: null, branchScoped: true, gorur: ["nairobi", "mombasa"] },
  magazaKanal: { role: "admin", branchId: null, branchScoped: true, gorur: ["nairobi"] },
  kanal: { role: "admin", branchId: null, branchScoped: true, gorur: [] },
  mudur: { role: "manager", branchId: "tuzla", branchScoped: false, gorur: ["tuzla"] },
  personel: { role: "staff", branchId: "marina", branchScoped: false, gorur: ["marina"] },
  magazaMuduru: { role: "manager", branchId: "nairobi", branchScoped: false, gorur: ["nairobi"] },
  magazaPersoneli: { role: "staff", branchId: "nairobi", branchScoped: false, gorur: ["nairobi"] },
  // Şubenin kendi hesabı (kurulumun açtığı: şubenin adresiyle, şubesine kilitli personel)
  magazaHesabi: { role: "staff", email: "nairobi@ornek.com", branchId: "nairobi", branchScoped: false, gorur: ["nairobi"] },
  // Kafelerin şubesiz personeli
  subesiz: { role: "staff", branchId: null, branchScoped: false, gorur: ["tuzla", "marina"] },
};

/** Kafelerin ortak kataloğu: kafesi olmayan sınırlı yönetici hammaddeyi, online kanalı da yoksa menüyü hiçbir sayfada görmez */
export const KAFE_MALZEMESI = "Deneme hammadde";
export const katalogIzi = (adlar: string) => new RegExp(`.{0,60}(?:${adlar}).{0,40}`, "i");

/** Panelin bütün sayfaları (dosya sisteminden: yeni sayfa kendiliğinden süpürmeye girer) */
export const SAYFALAR = (readdirSync("src/app/panel", { recursive: true }) as string[])
  .filter((f) => /(^|\/)page\.tsx$/.test(f))
  .map((f) => `/panel/${f}`.replace(/\/page\.tsx$/, ""))
  .sort();

export type Cizim = { agac: string } | { kapali: string };

/** Metinde kişinin görmediği şubelerin izi, adı ya da kimliği (boşsa sızıntı yok) */
export const sizinti = (r: Cizim, k: Kisi): string[] => {
  if ("kapali" in r) return SUBELER.filter((b) => !KISILER[k].gorur.includes(b) && r.kapali.includes(b));
  return SUBELER.filter((b) => !KISILER[k].gorur.includes(b)).flatMap((b) => new RegExp(`.{0,60}(?:iz-${b}|"${b}"|\\b${AD[b]}\\b).{0,40}`, "i").exec(r.agac)?.[0] ?? []);
};

/** Çizimdeki kayıt izleri, geçtiği sırayla */
export const izler = (r: Cizim) => ("agac" in r ? (r.agac.match(/iz-(?:tuzla|marina|nairobi|mombasa)/gi) ?? []) : []);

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

export type Supurme = Awaited<ReturnType<typeof supurmeKur>>;

/** Süpürmenin veritabanını kurar (`ad`: geçici veritabanının adı); göçler, şubeler, kişiler ve izli kayıtlar */
export async function supurmeKur(sunucu: string, ad: string) {
  const ids = {} as Record<Kisi, number>;
  const bugun = businessDate();
  const dun = addDays(bugun, -1);
  const ay = dun.slice(0, 7);
  const gecenAy = addDays(`${bugun.slice(0, 7)}-01`, -1).slice(0, 7);
  /** Kimlikle açılan sayfanın (yol) o şubedeki kaydı */
  const kimlik: Record<string, Partial<Record<Sube, string>>> = {};
  let jar = new Jar();

  const admin = postgres(sunucu, { max: 1, onnotice: () => {} });
  await admin.unsafe(`DROP DATABASE IF EXISTS ${ad} WITH (FORCE)`);
  await admin.unsafe(`CREATE DATABASE ${ad}`);
  const url = new URL(sunucu);
  url.pathname = `/${ad}`;
  Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: SECRET, ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: ASIL });
  delete process.env.RESEND_API_KEY;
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
  stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
  istemciKancalari("/panel");
  const db = (await import("../../src/server/db")).getDb();
  await migrate(db, { migrationsFolder: "drizzle" });
  for (const b of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...b, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
  for (const [i, id] of MAGAZALAR.entries())
    await db.insert(s.branches).values({ id, name: AD[id], kind: "fiziksel", posSource: "asilpos", sortOrder: 4 + i, currency: "KES", country: "KE", businessType: "perakende", sector: "ev_yasam", locale: "en", features: ["barkod", "varyant", "stok", "malkabul", "sayim", "icdepo"], active: true, email: `${id}@ornek.com` });

  for (const k of Object.keys(KISILER) as Kisi[]) {
    const { role, branchId, branchScoped, email } = KISILER[k];
    ids[k] = (await db.insert(s.users).values({ name: `Deneme ${k}`, email: email ?? `${k}@ornek.com`, role, branchId, branchScoped, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
  }
  await db.insert(s.userBranchScopes).values([...["online", "tuzla", "marina"].map((branchId) => ({ userId: ids.n, branchId })), { userId: ids.l, branchId: "nairobi" }, { userId: ids.t, branchId: "tuzla" }, ...["nairobi", "mombasa"].map((branchId) => ({ userId: ids.ikiMagaza, branchId })), ...["nairobi", "online"].map((branchId) => ({ userId: ids.magazaKanal, branchId })), { userId: ids.kanal, branchId: "online" }]);

  const kategori = (await db.insert(s.expenseCategories).values({ name: "Deneme gideri", section: "genel", sortOrder: 50 }).returning({ id: s.expenseCategories.id }))[0].id;
  const cari = (await db.insert(s.suppliers).values({ name: "Deneme tedarikçi", key: "deneme-tedarikci" }).returning({ id: s.suppliers.id }))[0].id;
  await db.insert(s.supplierEntries).values({ supplierId: cari, kind: "borc", date: dun, amount: 90, description: "Deneme borcu", costMode: "fatura", createdByName: "x" });
  const urunGrubu = (await db.insert(s.categories).values({ name: "Deneme kahve" }).returning({ id: s.categories.id }))[0].id;
  const kafeUrunu = String((await db.insert(s.products).values({ categoryId: urunGrubu, name: "Deneme latte", size: "M", price: 100 }).returning({ id: s.products.id }))[0].id);
  const liste = async (name: string, branchId: Sube | null) => {
    const [t] = await db.insert(s.checklistTemplates).values({ name, branchId, opensAt: "05:00", dueAt: "23:00", activeFrom: new Date("2026-01-01T00:00:00Z") }).returning({ id: s.checklistTemplates.id });
    const [m] = await db.insert(s.checklistItems).values({ templateId: t.id, label: `${name} maddesi`, type: "check" }).returning({ id: s.checklistItems.id });
    return { t: t.id, m: m.id };
  };
  const ortakListe = await liste("Ortak deneme listesi", null);
  const kaydet = (yol: string, b: Sube, id: string | number) => ((kimlik[yol] ??= {})[b] = String(id));

  for (const [i, b] of SUBELER.entries()) {
    const iz = `IZ-${b}`;
    const n = i + 1;
    await db.insert(s.users).values({ name: `${iz} hesap`, email: `iz-${b}@ornek.com`, role: "staff", branchId: b, passwordHash: "x" });
    kaydet("/panel/subeler/[id]", b, b);
    await db.insert(s.invoices).values({ date: dun, supplier: `${iz} firma`, description: iz, invoiceNo: `${iz}-1`, category: "Hammadde & İçecek", amount: 100 + n, payable: 120 + n, unpaid: true, note: iz, dueDate: addDays(bugun, 2), branchId: b, companyWide: false });
    await db.insert(s.expenseEntries).values({ date: dun, categoryId: kategori, description: `${iz} harcama`, amount: 30 + n, branchId: b, createdBy: iz });
    const [sabit] = await db.insert(s.fixedExpenses).values({ name: `${iz} sabit`, section: "genel", amount: 40 + n, note: iz, branchId: b, sortOrder: n }).returning({ id: s.fixedExpenses.id });
    await db.insert(s.fixedExpenseVersions).values({ fixedExpenseId: sabit.id, fromMonth: ay, period: "aylik", amount: 45 + n });
    await db.insert(s.investments).values({ name: `${iz} yatırım`, amount: 50 + n, note: iz, branchId: b });
    await db.insert(s.reminders).values({ title: `${iz} ödeme`, amount: 60 + n, dueDate: addDays(bugun, 1), anchorDate: addDays(bugun, 1), repeat: "monthly", note: iz, branchId: b });
    await db.insert(s.months).values({ month: ay, branchId: b, openDays: 20, posRevenue: 1000 * n, note: `${iz} ay notu` });
    await db.insert(s.salesLines).values({ month: ay, branchId: b, posName: `${iz} ürün`, qty: 3, revenue: 300 + n, note: iz });
    await db.insert(s.posDailySales).values({ date: dun, branchId: b, posName: `${iz} kasa ürünü`, qty: 1, revenue: 10 });
    await db.insert(s.cashReports).values({ date: dun, branchId: b, zTotal: 100 * n, cash: 100 * n, countedCash: 100 * n - 7, cashDiff: -7, handedOver: 10, handedTo: iz, note: `${iz} rapor`, submittedByName: iz, countedByName: iz, revision: 1 });
    await db.insert(s.cashOuts).values({ date: dun, branchId: b, amount: 5, kind: "teslim", description: iz, createdByName: iz });
    await db.insert(s.wasteEntries).values({ date: dun, branchId: b, kind: "zayi", name: `${iz} zayi`, qty: 1, unit: "adet", createdByName: iz });
    for (const [gun, status] of [[-5, "pending"], [-6, "rejected"]] as const) {
      const date = addDays(bugun, gun);
      await db.insert(s.staffRequests).values({ kind: "kapali-gun", subject: b === "tuzla" ? `gun:${date}` : `gun:${date}:${b}`, day: date, title: iz, payload: { date, reason: iz, branchId: b }, requestedByName: iz, status, ...(status === "rejected" ? { reviewedAt: new Date(), reviewedByName: iz } : {}) });
    }
    await db.insert(s.specialDays).values({ dateFrom: addDays(bugun, 20), dateTo: addDays(bugun, 20), kind: "kapali", title: `${iz} kapalı`, effect: -1, branchId: b, createdByName: iz });
    // Bugün ekranı iş gününe, Vardiya sayfası takvim gününün haftasına bakar: pazartesi 05:00'ten önce ikisi ayrı haftadadır
    for (const date of new Set([bugun, todayTR()])) await db.insert(s.shifts).values({ date, branchId: b, personRef: `n:${iz}`, personName: iz, kind: "work", startMin: 600, endMin: 900 });
    const l = await liste(`${iz} liste`, b);
    kaydet("/panel/kontrol/[id]", b, l.t);
    kaydet("/panel/kontrol/duzenle/[id]", b, l.t);
    for (const { t, m } of [l, ortakListe]) {
      const [run] = await db.insert(s.checklistRuns).values({ templateId: t, date: bugun, branchId: b, name: `${iz} kayıt`, opensAt: "05:00", dueAt: "23:00", items: [{ id: m, label: `${iz} madde`, type: "check", section: null, hint: null, required: true, unit: null, min: null, max: null }] as never }).returning({ id: s.checklistRuns.id });
      await db.insert(s.checklistAnswers).values({ runId: run.id, itemId: m, note: iz, answeredByName: iz });
    }
    const [p] = await db.insert(s.staff).values({ name: `${iz} personel`, netSalary: 1000, startMonth: ay, branchId: b }).returning({ id: s.staff.id });
    await db.insert(s.staffAdvances).values({ staffId: p.id, kind: "avans", amount: 10, date: dun, note: iz, createdByName: iz });
    await db.insert(s.staffDocuments).values({ staffId: p.id, kind: "hijyen", label: iz, note: iz, validUntil: addDays(bugun, 10), createdByName: iz });
    await db.insert(s.activityLog).values({ userName: iz, action: "Kasa raporu", detail: `${iz} kaydı`, branchId: b });
    await db.insert(s.notificationRecipients).values({ email: `adres-${iz.toLowerCase()}@ornek.com`, branchIds: [b], active: true });
  }

  // Kafelerin AsilPOS kasası, geçiş günü, sayımı ve gün sonları (Tahmini stok ve Ayarlar'ın kasa kartı); şubeler arası transfer
  await db.update(s.branches).set({ posSource: "asilpos" }).where(eq(s.branches.id, "tuzla"));
  const { ASILPOS_GROUP } = await import("../../src/lib/branch-settings/groups");
  const { putBranchSetting } = await import("../../src/server/branch-settings");
  const [malzeme] = await db.insert(s.ingredients).values({ name: KAFE_MALZEMESI, unit: "ml", countUnit: "LT", countGroup: "SÜT", category: "Süt" }).returning({ id: s.ingredients.id });
  for (const b of ["tuzla", "marina"] as const) {
    await db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, b, { switchDay: addDays(bugun, -40) }, "x"));
    await db.insert(s.stockCounts).values({ month: addDays(`${ay}-01`, -1).slice(0, 7), branchId: b, ingredientId: malzeme.id, qty: 41_500, factor: 1 });
    await db.insert(s.posDayReports).values({ date: dun, branchId: b, z: { zNo: 41, zTotal: 98_765, receiptCount: 321, openedAt: `${dun}T07:00:00.000Z`, closedAt: `${dun}T21:00:00.000Z` }, payments: [], ikram: [], source: "asilpos" } as never);
    await db.insert(s.stockEntries).values({ branchId: b, date: dun, ingredientId: malzeme.id, kind: "transfer", qty: b === "tuzla" ? 5 : -5, enteredQty: b === "tuzla" ? 5 : -5, enteredUnit: "ml", transferKey: "deneme-transfer", createdByName: "x" } as never);
  }

  // Mağazalar: ürün, iç depo, açık sayım, tamamlanmayı bekleyen çıkış, tamamlanmış mal kabul ve depo transferi
  const katalog = await import("../../src/server/perakende/katalog");
  const belge = await import("../../src/server/perakende/stok-belgesi");
  const depo = await import("../../src/server/perakende/ic-depo");
  const ana = { id: ids.genel, name: "Deneme genel", role: "admin" as const };
  for (const [i, b] of MAGAZALAR.entries()) {
    const iz = `IZ-${b}`;
    await db.insert(s.integrationState).values({ key: kasaStokKey(b), value: { seviye: 3, at: new Date().toISOString() } });
    const barkod = i === 0 ? "8680000000013" : "8680000000099";
    const urun = (await katalog.urunOlustur(ana, b, { ad: `${iz} havlu`, sku: `${iz}-1`, barkod, fiyat: 100_000 + i * 100, alisMaliyeti: 40_000 + i * 100 }, db)).urun;
    kaydet("/panel/magaza/urunler/[id]", b, urun.id);
    const d = await depo.depoKaydet(ana, b, { ad: `${iz} depo`, kod: null, not: null }, db);
    const okut = async (id: number) =>
      belge.okutmalariYaz(ana, id, { cihaz: "tel-0123456789abcdef0001", cihazAdi: null, gonderim: new Date().toISOString(), olaylar: [{ id: randomUUID(), barkod, adet: 2, geriAlinan: null, bolum: null, zaman: new Date().toISOString() }] }, db);
    const sayim = await belge.belgeAc(ana, b, { tur: "sayim", kapsam: "tam", not: iz }, db);
    kaydet("/panel/magaza/sayim/[id]", b, sayim.id);
    kaydet("/panel/magaza/sayim/[id]/dosya", b, sayim.id);
    const cikis = await belge.belgeAc(ana, b, { tur: "cikis", neden: "hasar", not: iz }, db);
    await okut(cikis.id);
    kaydet("/panel/magaza/stok-cikisi/[id]", b, cikis.id);
    const kabul = await belge.belgeAc(ana, b, { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: `${iz}-F1`, tedarikciAdi: `${iz} supplier` }, db);
    await okut(kabul.id);
    kaydet("/panel/magaza/mal-kabul/[id]", b, kabul.id);
    kaydet("/panel/magaza/mal-kabul/[id]/dosya", b, kabul.id);
    const transfer = await belge.belgeAc(ana, b, { tur: "transfer", hedefDepo: d.id }, db);
    await okut(transfer.id);
    kaydet("/panel/magaza/depo-transferi/[id]", b, transfer.id);
  }
  const dal = await import("../../src/server/auth/dal");
  const tutucu = await import("../../src/server/auth/istek-tutucusu");

  /** İşi kişinin oturumuyla koşar (`cerez`: şube seçimi, `asil`: kişi asıl yönetici sayılır) */
  const kisiyle = async <T>(k: Kisi, o: { cerez?: string | null; asil?: boolean }, is: () => Promise<T>): Promise<T> => {
    process.env.LADMIN_ANA_ADMIN = o.asil ? `${k}@ornek.com` : ASIL;
    jar = new Jar();
    const [u] = await db.select().from(s.users).where(eq(s.users.id, ids[k]));
    await dal.startSession(u);
    if (o.cerez) jar.set(BRANCH_COOKIE, o.cerez);
    return tutucu.kisiDeposu.run({}, is);
  };
  /** İşi çerezsiz istekte koşar (Claude bağlantısı, sesli asistan): kişi yalnız isteğin tutucusunda; `null` kapsamsız hesap */
  const cerezsiz = <T>(kisi: KapsamKisisi | null, is: () => Promise<T>): Promise<T> => {
    process.env.LADMIN_ANA_ADMIN = ASIL;
    jar = new Jar();
    return tutucu.kisiDeposu.run(kisi ? { kisi } : {}, is);
  };
  /** Sayfanın sunucu ağacı kişi olarak (istemciye giden prop'lar dahil); kapısı kapalıysa gittiği adres ya da "yok" */
  const ciz = async (k: Kisi, yol: string, o: { cerez?: string | null; sp?: Record<string, string>; id?: string; asil?: boolean } = {}): Promise<Cizim> => {
    return kisiyle(k, o, async () => {
      try {
        if (yol === "kabuk") {
          const Kabuk = ((await import("../../src/app/panel/layout")) as unknown as { default: (p: unknown) => unknown }).default;
          return { agac: agacMetni(await coz(Kabuk({ children: null }))) };
        }
        const Sayfa = ((await import(`../../src/app${yol}/page`)) as { default: (p: unknown) => unknown }).default;
        const params = { id: o.id ?? "0", cari: "deneme-tedarikci" };
        return { agac: agacMetni(await coz(Sayfa({ params: Promise.resolve(params), searchParams: Promise.resolve(o.sp ?? {}) }))) };
      } catch (e) {
        if ((e as Error).message === "NEXT_REDIRECT") return { kapali: (e as Error & { to: string }).to };
        if ((e as Error).message === "NEXT_NOT_FOUND") return { kapali: "yok" };
        throw new Error(`${k} ${yol}: ${(e as Error).message}`, { cause: e });
      }
    });
  };
  /** Sayfanın sunucu ağacı ve tarayıcıya çizilen hâli (istemci bileşenlerinin kendi yazıları yalnız ikincisinde) */
  const cizHtml = (k: Kisi, yol: string, o: { cerez?: string | null } = {}): Promise<{ agac: string; html: string }> =>
    kisiyle(k, o, async () => {
      const Sayfa = ((await import(`../../src/app${yol}/page`)) as { default: (p: unknown) => unknown }).default;
      const cozulen = await coz(Sayfa({}));
      return { agac: agacMetni(cozulen), html: await htmlCiz(cozulen) };
    });
  /** Kimlikle açılan sayfada verilecek kayıt: şubenin kaydı; ürün sayfası kafenin ortak kataloğu */
  const kayitOf = (yol: string, b: Sube): string | undefined => (yol === "/panel/urunler/[id]" ? kafeUrunu : kimlik[yol]?.[b]);
  const kapat = async () => {
    await db.$client.end();
    await admin.unsafe(`DROP DATABASE IF EXISTS ${ad} WITH (FORCE)`);
    await admin.end();
  };
  return { db, ids, bugun, dun, ay, gecenAy, kimlik, kafeUrunu, dal, tutucu, kisiyle, cerezsiz, ciz, cizHtml, kayitOf, kapat };
}
