// Ekranların para birimi kapısı (P3; src/lib/ekran-para.ts), gerçek Postgres'te. Kütüğe fikstürle para birimi KES olan
// iki şube yazılır (sihirbazın P9'dan beri açtığı Kenya şubesinin satırı; burada eylemsiz, doğrudan):
// - kapı: Nairobi (KES perakende) ya da Mombasa (KES kafe) seçiliyken her "para" ekranının sunucu kapısı (tipKapisi)
//   kapalı, kartı "Bu ekran bu şubenin para biriminde henüz gösterilmiyor" der ve düğmeleri yalnız Tuzla'ya ve Marina'ya
//   götürür; tipte de kapalı ekranda tipin metni gelir; her "parasiz" ekran açık (tipte kapalı değilse);
// - Tuzla, Marina ve "Tümü": her ekranın kapısı açık, eylem kapısı serbest; veritabanından okunan kütükle menü KP-10'un
//   altınıyla aynı;
// - eylemler: tutar yazan eylem KES şubesinde (seçili ya da formun şubesi) para birimi metniyle reddedilir; aynı eylem
//   Tuzla'da bu kapıya takılmaz.
// - PN16: Ödemeler'in "Ödendi"si ve "Geri al"ı (zilden de) kaydın şubesine ve seçili şubeye bakar; Tuzla'nın kaydında işlem
//   geçmişi metni eskisiyle bayt bayt aynı. Karaokenin şubesi KES ise seans eylemleri yönetici dahil reddedilir; Tuzla'da
//   değişmez. Zil şube kütüğünü bir kez okur (Tümü, Tuzla, Nairobi).
//
// EKRAN_PARA_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/ekran-para-db.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

import { desc, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { BRANCH_FEATURE_IDS, featureInScope, kapsamParaBirimi, kapsamSubeTipi } from "../src/lib/branch-features";
import { ALL_BRANCHES, BRANCH_COOKIE, DEFAULT_BRANCHES, type BranchRow } from "../src/lib/branches";
import { EKRAN_PARA_SINIFI, ekranParadaAcik, ekranParaSinifi, PARA_KAPALI_BASLIK, paraKapaliHatasiMetni } from "../src/lib/ekran-para";
import { ekranParaMetin } from "../src/lib/ekran-para-metin";
import { dateTR, tl } from "../src/lib/format";
import { KESIRSIZ_TUTAR } from "../src/lib/para";
import { ekranTipteAcik, tipKapaliMetni, tipliEkran } from "../src/lib/sube-tipi";
import { BASKA_PARA_KAYDI, YABANCI_KAR_HEDEFI, YABANCI_PNL_HUCRESI } from "../src/lib/yabanci-rapor";
import { stateKeysOf } from "../src/lib/asilpos/status";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.EKRAN_PARA_TEST_DATABASE_URL;
const DB_NAME = `lm_ekran_para_${process.pid}`;
const SECRET = "ekran-para-testi-icin-en-az-otuz-iki-karakterlik-anahtar";
const PASSWORD = "Ekran-Para-Testi-4821";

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

/** Fikstür: para birimi KES olan iki şube (profil sütunları açıkça) */
const KES = [
  { id: "nairobi", name: "Nairobi", sortOrder: 5, features: ["barkod", "stok", "iade", "mobilpara"], country: "KE", currency: "KES", businessType: "perakende", sector: "ev_yasam", locale: "en" },
  { id: "mombasa", name: "Mombasa", sortOrder: 6, features: ["karaoke", "siparis"], country: "KE", currency: "KES", businessType: "kafe", sector: null, locale: "en" },
] as const;

/** Kalıbın örnek adresi ([id] yerine örnek bölüm) */
const adres = (kalip: string) => kalip.replace(/\[[^\]]+\]/g, "ornek");
const metin = (n: ReactNode) => renderToStaticMarkup(n as never).replace(/&#x27;/g, "'").replace(/&amp;/g, "&");

describe("ekranların para birimi kapısı, veritabanında", { skip: !SERVER_URL && "EKRAN_PARA_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let dal: typeof import("../src/server/auth/dal");
  let kapi: typeof import("../src/components/panel/tip-kapisi");
  let ekran: typeof import("../src/server/ekran-tipi");
  let branches: typeof import("../src/server/branches");
  let cash: typeof import("../src/server/actions/cash-report");
  let pnl: typeof import("../src/server/actions/pnl");
  let aySonu: typeof import("../src/server/actions/ay-sonu");
  let reminders: typeof import("../src/server/actions/reminders");
  let suppliers: typeof import("../src/server/actions/suppliers");
  let invoices: typeof import("../src/server/actions/invoices");
  let expenses: typeof import("../src/server/actions/expenses");
  let stokGirisi: typeof import("../src/server/actions/stok-girisi");
  let stokDefteri: typeof import("../src/server/actions/stok-defteri");
  let stock: typeof import("../src/server/actions/stock");
  let costs: typeof import("../src/server/actions/costs");
  let karaoke: typeof import("../src/server/actions/karaoke");
  let notifications: typeof import("../src/server/actions/notifications");
  let jar = new Jar();
  let adminId = 0;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: SECRET, ADMIN_2FA_OPTIONAL: "1" });
    delete process.env.RESEND_API_KEY;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => jar, headers: async () => new Headers({ "next-action": "test" }) });
    stub("next/navigation", {
      useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }),
      usePathname: () => "/panel",
      useSearchParams: () => new URLSearchParams(""),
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
    const nextServer = require("next/server") as typeof import("next/server");
    stub("next/server", { ...nextServer, connection: async () => {}, after: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const b of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...b, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    for (const b of KES) await db.insert(s.branches).values({ ...b, features: [...b.features], kind: "fiziksel", posSource: "asilpos", active: true });
    const { hashPassword } = await import("../src/server/auth/password");
    const [a] = await db.insert(s.users).values({ name: "Yönetici", email: "yonetici@ornek.com", role: "admin", passwordHash: await hashPassword(PASSWORD) }).returning({ id: s.users.id });
    adminId = a.id;
    dal = await import("../src/server/auth/dal");
    kapi = await import("../src/components/panel/tip-kapisi");
    ekran = await import("../src/server/ekran-tipi");
    branches = await import("../src/server/branches");
    cash = await import("../src/server/actions/cash-report");
    pnl = await import("../src/server/actions/pnl");
    aySonu = await import("../src/server/actions/ay-sonu");
    reminders = await import("../src/server/actions/reminders");
    suppliers = await import("../src/server/actions/suppliers");
    invoices = await import("../src/server/actions/invoices");
    expenses = await import("../src/server/actions/expenses");
    stokGirisi = await import("../src/server/actions/stok-girisi");
    stokDefteri = await import("../src/server/actions/stok-defteri");
    stock = await import("../src/server/actions/stock");
    costs = await import("../src/server/actions/costs");
    karaoke = await import("../src/server/actions/karaoke");
    notifications = await import("../src/server/actions/notifications");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const oturum = async (sube: string | null) => {
    jar = new Jar();
    const [u] = await db.select().from(s.users).where(eq(s.users.id, adminId));
    await dal.startSession(u);
    if (sube) jar.set(BRANCH_COOKIE, sube);
  };
  const hata = (r: { ok: boolean; error?: string }) => (r.ok ? null : (r.error ?? ""));

  test("kapı: KES şubesinde para ekranı kapalı (tipin metni önce), parasız ekran açık; düğmeler yalnız Türkiye şubelerine", async () => {
    const kutuk = (await branches.listBranches()) as BranchRow[];
    for (const sube of ["nairobi", "mombasa"]) {
      await oturum(sube);
      const tip = kapsamSubeTipi(sube, kutuk);
      assert.equal(kapsamParaBirimi(sube, kutuk), "KES", `${sube}: kütükten para birimi`);
      for (const [kalip, k] of Object.entries(EKRAN_PARA_SINIFI)) {
        const yol = adres(kalip);
        const kart = await kapi.tipKapisi(yol, { admin: true });
        const tipteKapali = !!tipliEkran(yol) && !ekranTipteAcik(yol, tip);
        // Şubenin tipindeki sınıf (KP-56: Bugün mağaza şubesinde parasız, Nairobi'de açık; P8: kafede hazır, Mombasa'da açık)
        const sinif = ekranParaSinifi(k, tip);
        // Parasız ve biçimleyiciye geçmiş ("hazir": mağazanın Ürünler ve Ürün bul ekranları KP-23, Stok özeti KP-24a, sayım ekranı
        // KP-24b) ekran KES şubesinde açık
        if (sinif !== "para" && !tipteKapali) {
          assert.equal(kart, null, `${sube} ${kalip}: ${sinif === "hazir" ? "hazır" : "parasız"} ekran açık`);
          assert.equal(await ekran.ekranKapaliHatasi(yol), null, `${sube} ${kalip}: eylem kapısı serbest`);
          continue;
        }
        assert.ok(kart, `${sube} ${kalip}: kapı kapalı`);
        const html = metin(kart);
        if (tipteKapali) {
          // Kart şubenin dilinde (KP-49 artığı; Nairobi ve Mombasa İngilizce), eylemin reddi Türkçe
          assert.ok(html.includes(tipKapaliMetni(tipliEkran(yol)!, "en").baslik), `${sube} ${kalip}: tipin metni önce, şubenin dilinde`);
          assert.equal(await ekran.ekranKapaliHatasi(yol), `${tipliEkran(yol)!.ad} bu şubede kullanılmıyor`);
        } else {
          assert.ok(html.includes(PARA_KAPALI_BASLIK), `${sube} ${kalip}: para biriminin metni`);
          assert.equal(await ekran.ekranKapaliHatasi(yol), paraKapaliHatasiMetni(yol), `${sube} ${kalip}: eylem metni`);
          assert.equal(await ekran.paraKapaliHatasi(yol), paraKapaliHatasiMetni(yol));
        }
        // Düğmeler yalnız ekranın açık olduğu şubelere: her tipte para olan ekranın kartında KES şubesi yok (parasız ama tipte
        // kapalı ya da hazır ama tipte kapalı ekranın kartı onu açık olan KES şubesine götürebilir: perakende Nairobi'de
        // Tahmini stok → Mombasa, kafe Mombasa'da Ürünler → Nairobi)
        if (sinif === "para" && !k.perakende) assert.doesNotMatch(html, /sube=nairobi|sube=mombasa/, `${sube} ${kalip}: KES şubesine düğme yok`);
        for (const [, id] of html.matchAll(/sube=([a-z]+)/g)) {
          const b = kutuk.find((x) => x.id === id)!;
          assert.ok(ekranTipteAcik(yol, b) && ekranParadaAcik(yol, b.currency, b), `${sube} ${kalip}: ${id} düğmesi açık şubeye`);
        }
        if (!tipteKapali && !kalip.includes("komisyonlar")) assert.match(html, /sube=tuzla/, `${sube} ${kalip}: Tuzla'ya düğme`);
      }
      // Bugün: perakende Nairobi'de parasız içerikle (KP-56), kafe Mombasa'da şubenin para biriminde (P8) açık; eylem kapısı aynı
      assert.equal(await kapi.tipKapisi("/panel/bugun", { admin: true }), null, `${sube}: Bugün açık`);
      assert.equal(await ekran.paraKapaliHatasi("/panel/bugun"), null, `${sube}: Bugün'ün eylem kapısı sayfayla aynı`);
    }
  });

  test("para birimince kapalı ekranın kartı kişinin dilinde: İngilizce seçende başlık, neden ve açık şubeler İngilizce", async () => {
    const kartlar = async () => {
      await oturum("mombasa");
      return Promise.all(["/panel/urunler", "/panel/faturalar"].map(async (yol) => metin(await kapi.tipKapisi(yol, { admin: true }))));
    };
    const tr = await kartlar();
    await db.update(s.users).set({ locale: "en" }).where(eq(s.users.id, adminId));
    try {
      const en = await kartlar();
      for (const [i, html] of en.entries()) {
        assert.ok(tr[i].includes(PARA_KAPALI_BASLIK), "dil seçmeyende Türkçe");
        assert.ok(html.includes(ekranParaMetin.en.baslik), html);
        assert.doesNotMatch(html.replace(/<[^>]*>/g, " "), /[çğıöşüÇĞİÖŞÜ]|şube|para birimi/, html);
        assert.match(html, /sube=tuzla/);
      }
    } finally {
      await db.update(s.users).set({ locale: null }).where(eq(s.users.id, adminId));
    }
  });

  test("kapı: Tuzla, Marina ve Tümü'de her ekran açık, eylem kapısı serbest; menü KP-10'un altınıyla aynı", async () => {
    const kutuk = (await branches.listBranches()) as BranchRow[];
    for (const sube of ["tuzla", "marina", null]) {
      await oturum(sube);
      for (const kalip of Object.keys(EKRAN_PARA_SINIFI)) {
        const yol = adres(kalip);
        assert.equal(await kapi.tipKapisi(yol, { admin: true }), null, `${sube ?? "Tümü"} ${kalip}`);
        assert.equal(await ekran.ekranKapaliHatasi(yol), null, `${sube ?? "Tümü"} ${kalip}: eylem`);
        assert.equal(await ekran.paraKapaliHatasi(yol), null);
      }
      assert.equal(await ekran.seciliParaBirimi(), sube ? "TRY" : null);
    }
    // Menü: veritabanının kütüğüyle (KES şubeleri dahil) Tuzla, Marina ve Tümü'nün ağacı, paleti ve sekmeleri aynı
    const { navTreeFor, paraAgaci, NAV_GROUPS, NAV_FOOTER, screenFeatureOn, SECTION_TABS, sectionTabsFor, bottomNavFor } = await import("../src/components/panel/nav");
    const GOLDEN = JSON.parse(readFileSync(join(__dirname, "fixtures", "kp10-kafe-menu.golden.json"), "utf8"));
    for (const scope of ["tuzla", "marina", ALL_BRANCHES]) {
      for (const role of ["admin", "manager", "staff"] as const) {
        const features = BRANCH_FEATURE_IDS.filter((f) => featureInScope(f, scope, kutuk));
        const tip = kapsamSubeTipi(scope, kutuk);
        const para = kapsamParaBirimi(scope, kutuk);
        const allowed = (i: { roles: readonly string[]; href: string }) => i.roles.includes(role) && screenFeatureOn(i.href, features, tip) && ekranParadaAcik(i.href, para);
        const tree = paraAgaci(navTreeFor(role, features, tip), para).map((x) => ({ id: x.id, label: x.label, href: x.href ?? null, children: x.children?.map((c) => ({ id: c.id, label: c.label, href: c.href })) ?? null }));
        const beklenen = GOLDEN[`${scope}:${role}`];
        assert.deepEqual(tree, beklenen.tree, `${scope}:${role} ağaç`);
        assert.deepEqual([...NAV_GROUPS.flatMap((g) => g.items.filter(allowed)), ...NAV_FOOTER.filter(allowed)].map((i) => i.href), beklenen.palette, `${scope}:${role} palet`);
        assert.deepEqual(
          [false, true].map((assistant) => bottomNavFor(role, { assistant, features, tip, para }).map((i) => i.id + "|" + (i.href ?? ""))),
          beklenen.bottom,
          `${scope}:${role} alt menü`,
        );
        assert.deepEqual(
          Object.fromEntries(Object.keys(SECTION_TABS).map((x) => [x, sectionTabsFor(x as keyof typeof SECTION_TABS, role, tip, para).map((t) => t.href)])),
          beklenen.tabs,
          `${scope}:${role} sekmeler`,
        );
      }
    }
  });

  test("eylemler: tutar yazan eylem KES şubesinde reddedilir; Tuzla'da bu kapıya takılmaz", async () => {
    const PARA = /para biriminde henüz kullanılamıyor$/;
    // Formun şubesi KES: Tuzla seçiliyken de reddedilir (para ekranlarının örnekleri aşağıdaki testlerde: fatura, harcama,
    // stok, maaş). Kasa raporu P8a'da, Genel bakış ve Gelir-gider P10a'da hazır: Gelir-gider'in ay cirosu KES şubesinin
    // kendi satırına şilinle yazılır (küsurat reddedilir); kâr hedefi o şubeye yazılmaz (ay sonu tahmini P11)
    await oturum("tuzla");
    assert.equal(hata(await pnl.setMonthField("2026-11", "posRevenue", 1000, "nairobi")), null);
    assert.equal(hata(await pnl.setMonthField("2026-11", "posRevenue", 1000.5, "nairobi")), KESIRSIZ_TUTAR);
    assert.equal(hata(await aySonu.saveProfitTarget({ scope: "mombasa", amount: 1000 })), YABANCI_KAR_HEDEFI);
    // Seçili şube KES: işletme geneli ekranın eylemi de (Ödemeler); Gelir-gider'in elle hücresi (işletme geneli Türk lirası)
    await oturum("nairobi");
    const hatirlatici = { id: null, title: "Kira", kind: "kira", amount: 1000, dueDate: "2026-12-20", repeat: "none", remindDaysBefore: 3, note: null, active: true } as never;
    assert.equal(hata(await reminders.saveReminder(hatirlatici)), paraKapaliHatasiMetni("/panel/hatirlaticilar"));
    assert.equal(hata(await pnl.setPnlCell("2026-11", "manual:Kanıt", 1000)), YABANCI_PNL_HUCRESI);
    assert.equal(hata(await pnl.setMonthField("2026-11", "posRevenue", 1000)), null);
    // Açık gün sayısı tutar değil: kapı yok
    assert.doesNotMatch(hata(await pnl.setMonthField("2026-11", "openDays", 26)) ?? "", PARA);
    // Tuzla: aynı eylemler bu kapıya takılmaz (kendi doğrulamaları sürer)
    await oturum("tuzla");
    assert.doesNotMatch(hata(await cash.sendCashTestEmail("tuzla")) ?? "", PARA);
    // Kasa raporu hazır (P8a): KES şubesinin deneme e-postası da para birimi kapısına takılmaz
    assert.doesNotMatch(hata(await cash.sendCashTestEmail("nairobi")) ?? "", PARA);
    assert.doesNotMatch(hata(await pnl.setMonthField("2026-11", "posRevenue", 1000, "tuzla")) ?? "", PARA);
    assert.doesNotMatch(hata(await aySonu.saveProfitTarget({ scope: "tuzla", amount: 1000 })) ?? "", PARA);
    assert.doesNotMatch(hata(await reminders.saveReminder(hatirlatici)) ?? "", PARA);
    await oturum(null);
    assert.doesNotMatch(hata(await pnl.setMonthField("2026-11", "posRevenue", 1000, "marina")) ?? "", PARA);
  });

  // İnceleme bulguları (P3, 2. tur): kapı yalnız seçili kapsama değil, kaydın şubesine de bakar; işletme geneli kayıt
  // (tedarikçi kartı, alış faturası) para birimi Türk lirası olmayan şubeye hiçbir yoldan bağlanmaz; "Geri al" uçları da
  // kaydetmenin kapısından geçer
  test("tedarikçi kartı ve fatura: KES şubesi faturanın şubesi olmaz (kart, varsayılan, geri alma)", async () => {
    const FATURA = paraKapaliHatasiMetni("/panel/faturalar");
    await oturum("tuzla");
    const kart = { name: "Kanıt Tedarik", aliases: [], paymentTermDays: null, paymentMethod: null, paidOnDelivery: false } as never;
    const ilk = await suppliers.saveSupplier({ ...(kart as object), id: null } as never);
    assert.equal(hata(ilk), null, "kart açılır");
    const [card] = await db.select().from(s.suppliers).where(eq(s.suppliers.name, "Kanıt Tedarik"));
    // Şubesi seçilmemiş fatura (kartın adıyla)
    const [f] = await db.insert(s.invoices).values({ date: "2026-12-01", supplier: "Kanıt Tedarik", category: "Diğer", amount: 1000, payable: 1000, source: "manual", origin: "manual" } as never).returning({ id: s.invoices.id });
    // Kartın "Faturaların şubesi" KES olamaz; "şubesi seçilmemiş faturalara da uygula" yazmaz
    const r = await suppliers.saveSupplier({ ...(kart as object), id: card.id, invoiceBranch: "nairobi", applyToUnassigned: true } as never);
    assert.equal(hata(r), FATURA, "kartın varsayılanı KES şubesi olamaz");
    assert.equal((await db.select().from(s.invoices).where(eq(s.invoices.id, f.id)))[0].branchId, null, "fatura şubesiz kaldı");
    assert.equal((await db.select().from(s.suppliers).where(eq(s.suppliers.id, card.id)))[0].defaultBranchId, null, "kart değişmedi");
    // KES şubesi seçiliyken kart hiç yazılmaz (Tedarikçiler orada kapalı)
    await oturum("nairobi");
    assert.equal(hata(await suppliers.saveSupplier({ ...(kart as object), id: card.id } as never)), paraKapaliHatasiMetni("/panel/tedarikciler"));
    // Eski bir kayıtta kalmış KES varsayılanı yok sayılır: şubesiz yeni fatura KES şubesine yazılmaz
    await oturum("tuzla");
    await db.update(s.suppliers).set({ defaultBranchId: "nairobi" }).where(eq(s.suppliers.id, card.id));
    const yeni = await invoices.saveInvoice({ id: null, date: "2026-12-02", supplier: "Kanıt Tedarik", description: null, invoiceNo: null, category: "Diğer", amount: 2000, discount: 0, payable: 2000, unpaid: true, note: null, vat: 0, dueDate: null } as never);
    assert.equal(hata(yeni), null, "fatura yazılır");
    const [son] = await db.select().from(s.invoices).where(eq(s.invoices.payable, 2000));
    assert.equal(son.branchId, null, "KES varsayılanı yok sayıldı: şubesi seçilmemiş");
    // Toplu "Şube ata…" ve fatura penceresi: KES şubesi reddedilir
    assert.equal(hata(await invoices.setInvoiceBranch({ ids: [f.id], value: "nairobi" })), FATURA);
    assert.equal(hata(await invoices.saveInvoice({ id: null, date: "2026-12-03", supplier: "Kanıt Tedarik", description: null, invoiceNo: null, category: "Diğer", amount: 3000, discount: 0, payable: 3000, unpaid: true, note: null, vat: 0, dueDate: null, branch: "nairobi" } as never)), FATURA);
    // Geri alma kopyası KES şubesine fatura yazmaz (Tuzla seçiliyken de)
    const kopya = { date: "2026-12-04", supplier: "Kanıt Tedarik", description: null, invoiceNo: null, category: "Diğer", amount: 4000, discount: 0, payable: 4000, unpaid: true, note: null, source: "manual", origin: "manual", externalId: null, vat: 0, dueDate: null, parasutUnpaid: null, outstanding: null, branchId: "nairobi" };
    assert.equal(hata(await invoices.restoreInvoice(kopya as never)), FATURA);
    await oturum("nairobi");
    assert.equal(hata(await invoices.restoreInvoice({ ...kopya, branchId: null } as never)), FATURA);
    assert.equal((await db.select().from(s.invoices).where(eq(s.invoices.payable, 4000))).length, 0, "geri alma yazmadı");
    // Tuzla'ya geri alma bu kapıya takılmaz
    await oturum("tuzla");
    assert.equal(hata(await invoices.restoreInvoice({ ...kopya, branchId: "tuzla" } as never)), null);
  });

  // P10b: Aylık harcamalar KES şubesinde açık (hazır). Geri alma kaydetmenin kapısından geçer: kopya seçili şubenin
  // kendi para biriminde yazılır (küsurat reddedilir), başka para birimli şubeye yazılmaz
  test("harcamanın geri alınması kaydetmenin kapısından geçer", async () => {
    const [cat] = await db.insert(s.expenseCategories).values({ name: "Kanıt gideri" }).returning({ id: s.expenseCategories.id });
    const kopya = { date: "2026-12-05", categoryId: cat.id, description: "kanıt", amount: 5260, paymentMethod: "nakit" as const, note: null };
    await oturum("nairobi");
    assert.equal(hata(await expenses.restoreExpenseEntry({ ...kopya, amount: 5260.5 })), KESIRSIZ_TUTAR, "şilinde küsurat yok");
    assert.equal(hata(await expenses.restoreExpenseEntry(kopya)), null, "seçili şubenin kopyası (şubesiz) kendi satırına");
    const yazilan = await db.select().from(s.expenseEntries).where(eq(s.expenseEntries.amount, 5260));
    assert.deepEqual(yazilan.map((e) => e.branchId), ["nairobi"]);
    await oturum("tuzla");
    assert.equal(hata(await expenses.restoreExpenseEntry({ ...kopya, branchId: "nairobi", amount: 5261 })), BASKA_PARA_KAYDI, "Tuzla seçiliyken KES şubeli kopya");
    assert.equal((await db.select().from(s.expenseEntries).where(eq(s.expenseEntries.amount, 5261))).length, 0);
    assert.equal(hata(await expenses.restoreExpenseEntry({ ...kopya, branchId: "tuzla" })), null, "Tuzla'ya geri alınır");
  });

  test("stok: mal girişi, transfer, stok defteri ve sayımın ek kalemleri kaydın şubesine bakar", async () => {
    const MAL = paraKapaliHatasiMetni("/panel/sayim/mal-girisi");
    const [ing] = await db.insert(s.ingredients).values({ name: "Kanıt unu", category: "Kuru gıda", unit: "gr" } as never).returning({ id: s.ingredients.id });
    const { businessDate: todayTR } = await import("../src/lib/cash-report");
    const satir = { ingredientId: ing.id, qty: 1, unit: "KG", factor: 1000, amount: 500 };
    await oturum("tuzla");
    assert.equal(hata(await stokGirisi.addStockEntries({ kind: "giris", date: todayTR(), lines: [satir], branchId: "mombasa" } as never)), MAL, "Tuzla seçiliyken Mombasa'ya mal girişi");
    assert.equal((await db.select().from(s.stockEntries).where(eq(s.stockEntries.branchId, "mombasa"))).length, 0);
    await oturum(null);
    assert.equal(hata(await stokGirisi.addStockTransfer({ fromBranchId: "tuzla", toBranchId: "mombasa", date: todayTR(), lines: [{ ...satir, amount: null }] } as never)), MAL, "transferin giren ucu");
    assert.equal(hata(await stokGirisi.addStockTransfer({ fromBranchId: "mombasa", toBranchId: "tuzla", date: todayTR(), lines: [{ ...satir, amount: null }] } as never)), MAL, "transferin çıkan ucu");
    await oturum("tuzla");
    assert.equal(hata(await stokDefteri.startStockLedger({ branchId: "mombasa", month: "2026-11" })), paraKapaliHatasiMetni("/panel/sayim/eldeki"), "defterin şubesi");
    assert.equal(hata(await stock.saveStockExtras("2026-12", [{ name: "Kanıt", unit: "adet", qty: 1, unitPrice: 10 }], undefined, "mombasa")), paraKapaliHatasiMetni("/panel/sayim"), "sayımın ek kalemi");
    // Tuzla'nın kendi kaydı bu kapıya takılmaz
    assert.equal(hata(await stokGirisi.addStockEntries({ kind: "giris", date: todayTR(), lines: [satir], branchId: "tuzla" } as never)), null);
  });

  test("Maaşlar: kişinin şubesi KES ise maaşa dokunan değişiklik reddedilir, ad ve sıra serbest", async () => {
    const MAAS = paraKapaliHatasiMetni("/panel/personel");
    await oturum(null);
    assert.equal(hata(await costs.saveStaff([{ id: null, name: "Kanıt Kişi", netSalary: 30000, extras: 0, branchId: "nairobi" }])), MAAS, "Tümü'de KES şubesine yeni kişi");
    assert.equal((await db.select().from(s.staff).where(eq(s.staff.name, "Kanıt Kişi"))).length, 0);
    // Fikstürle var olan KES personeli (bugün sihirbaz açtırmaz; kapı eski kayda da bakar)
    const [k] = await db.insert(s.staff).values({ name: "Nairobi Kişi", netSalary: 1000, extras: 0, branchId: "nairobi" }).returning({ id: s.staff.id });
    const satir = { id: k.id, name: "Nairobi Kişi", netSalary: 1000, extras: 0 };
    assert.equal(hata(await costs.saveStaff([{ ...satir, name: "Nairobi Kişisi" }])), null, "yalnız ad: serbest (Tümü listeyi bütün kaydeder)");
    assert.equal(hata(await costs.saveStaff([{ ...satir, netSalary: 2000 }])), MAAS, "maaş değişikliği");
    assert.equal(hata(await costs.saveStaff([{ ...satir, branchId: "tuzla" }])), MAAS, "KES şubesinden taşıma");
    assert.equal(hata(await costs.endStaff(k.id, "2026-11")), MAAS, "bitiş ayı");
    assert.equal(hata(await costs.saveStaff([], [k.id])), MAAS, "silme");
    assert.equal((await db.select().from(s.staff).where(eq(s.staff.id, k.id)))[0].netSalary, 1000);
    // Tuzla'nın kişisi bu kapıya takılmaz
    assert.equal(hata(await costs.saveStaff([{ id: null, name: "Tuzla Kişi", netSalary: 30000, extras: 0, branchId: "tuzla" }])), null);
  });
  // ---------------------------------------------------------------- PN16 (K-21, K-22)

  const kayitHatirlatici = async (branchId: string | null, title: string) => {
    const [r] = await db.insert(s.reminders).values({ title, kind: "kira", amount: 1000, dueDate: "2026-12-20", anchorDate: "2026-12-20", repeat: "none", remindDaysBefore: 3, active: true, branchId }).returning();
    return r;
  };
  const sonIslem = async () => (await db.select().from(s.activityLog).orderBy(desc(s.activityLog.id)).limit(1))[0];

  test("Ödemeler: Ödendi ve Geri al kaydın şubesine ve seçili şubeye bakar; Tuzla'nın metni aynı", async () => {
    const ODEMELER = paraKapaliHatasiMetni("/panel/hatirlaticilar");
    const nai = await kayitHatirlatici("nairobi", "Nairobi kirası");
    const tuz = await kayitHatirlatici("tuzla", "Tuzla kirası");
    const ort = await kayitHatirlatici(null, "Ortak aidat");
    const snap = { dueDate: "2026-12-20", anchorDate: "2026-12-20", active: true, lastDoneAt: null, amount: 1000, note: null };
    // Kaydın şubesi KES: Tuzla seçiliyken de reddedilir, kayıt değişmez
    await oturum("tuzla");
    assert.equal(hata(await reminders.markReminderDone(nai.id)), ODEMELER);
    assert.equal(hata(await reminders.restoreReminder(nai.id, snap)), ODEMELER);
    // Ertelemenin kopyası (removeId) KES şubesinin kaydıysa da
    assert.equal(hata(await reminders.restoreReminder(tuz.id, snap, nai.id)), ODEMELER);
    const [naiSonra] = await db.select().from(s.reminders).where(eq(s.reminders.id, nai.id));
    assert.equal(naiSonra.active, true);
    assert.equal(naiSonra.lastDoneAt, null);
    // Seçili şube KES: Türk lirası kaydı da (Ödemeler o şubede kapalı)
    await oturum("nairobi");
    assert.equal(hata(await reminders.markReminderDone(tuz.id)), ODEMELER);
    assert.equal(hata(await reminders.restoreReminder(tuz.id, snap)), ODEMELER);
    // Tuzla, Marina ve Tümü: geçer; işlem geçmişinin metni eski biçimle bayt bayt aynı (Türk lirası)
    for (const [sube, r] of [["tuzla", tuz], [ALL_BRANCHES, ort]] as const) {
      await oturum(sube);
      const d = await reminders.markReminderDone(r.id);
      assert.equal(hata(d), null, sube);
      const log = await sonIslem();
      assert.equal(log.action, "Ödeme yapıldı");
      assert.equal(log.detail, `${r.title} · ${dateTR(r.dueDate)} · ${tl(1000)}`);
      assert.equal(hata(await reminders.restoreReminder(r.id, (d as { data: { prev: typeof snap } }).data.prev)), null, sube);
      assert.equal((await sonIslem()).detail, `${r.title} · ${dateTR(r.dueDate)}`);
    }
    await oturum("marina");
    assert.equal(hata(await reminders.markReminderDone(ort.id)), null);
    await db.delete(s.reminders).where(eq(s.reminders.id, nai.id));
  });

  test("Son ödenenler › Geri al: Ödendi'den sonra şubesinin parası değişen kayda silinen tutar geri yazılmaz; Tuzla'da geri gelir (K-05)", async () => {
    const ODEMELER = paraKapaliHatasiMetni("/panel/hatirlaticilar");
    const [kdv] = await db.insert(s.reminders).values({ title: "Tuzla KDV", kind: "vergi", amount: 4321, dueDate: "2026-12-28", anchorDate: "2026-12-28", repeat: "monthly", remindDaysBefore: 3, active: true, branchId: "tuzla" }).returning();
    const oku = async () => (await db.select().from(s.reminders).where(eq(s.reminders.id, kdv.id)))[0];
    await oturum("tuzla");
    assert.equal(hata(await reminders.markReminderDone(kdv.id)), null);
    assert.equal((await oku()).amount, null, "KDV tutarı Ödendi'de silinir");
    // Kayıt artık KES şubesinin: hiçbir şey yazılmaz
    await db.update(s.reminders).set({ branchId: "nairobi" }).where(eq(s.reminders.id, kdv.id));
    const once = await oku();
    assert.equal(hata(await reminders.undoRecentPaid("reminder", kdv.id)), ODEMELER);
    assert.deepEqual(await oku(), once, "reddedilen geri al kaydı değiştirmez");
    // Tuzla'nın kaydında bugünkü gibi: tarih ve tutar geri gelir
    await db.update(s.reminders).set({ branchId: "tuzla" }).where(eq(s.reminders.id, kdv.id));
    assert.equal(hata(await reminders.undoRecentPaid("reminder", kdv.id)), null);
    const sonra = await oku();
    assert.deepEqual([sonra.amount, sonra.dueDate, sonra.active], [4321, "2026-12-28", true]);
    await db.delete(s.reminders).where(eq(s.reminders.id, kdv.id));
  });

  test("karaoke: karaokenin şubesi KES ise seans eylemleri yönetici dahil reddedilir; Tuzla'da kapı yok", async () => {
    const KARAOKE = paraKapaliHatasiMetni("/panel/karaoke");
    const [tuzla] = await db.select().from(s.branches).where(eq(s.branches.id, "tuzla"));
    // Karaoke Mombasa'da (KES kafe): Tuzla'nın karaokesi kapatılır
    await db.update(s.branches).set({ features: (tuzla.features ?? []).filter((f) => f !== "karaoke") }).where(eq(s.branches.id, "tuzla"));
    try {
      for (const sube of ["tuzla", "mombasa", null]) {
        await oturum(sube);
        assert.equal(hata(await karaoke.startKaraokeTimer({ minutes: 30, label: "Kanıt", guests: 2, force: true })), KARAOKE, String(sube));
        assert.equal(hata(await karaoke.extendKaraokeSession(1, 15, { force: true })), KARAOKE);
        assert.equal(hata(await karaoke.endKaraokeSession(1)), KARAOKE);
        assert.equal(hata(await karaoke.markKaraokeNoShow(1)), KARAOKE);
        assert.equal(hata(await karaoke.undoKaraokeNoShow(1)), KARAOKE);
        assert.equal(hata(await karaoke.syncKaraokeNow()), KARAOKE);
      }
      assert.equal((await db.select().from(s.karaokeSessions)).length, 0);
    } finally {
      await db.update(s.branches).set({ features: tuzla.features }).where(eq(s.branches.id, "tuzla"));
    }
    // Karaoke Tuzla'da (Türk lirası): kapı yok, sayaç başlar
    await oturum("tuzla");
    const r = await karaoke.startKaraokeTimer({ minutes: 30, label: "Kanıt", guests: 2, force: true });
    assert.equal(hata(r), null);
    assert.equal(hata(await karaoke.endKaraokeSession((r as { data: { id: number } }).data.id)), null);
  });

  test("zil ve şube sayfası: Nairobi'nin reddedilen gün sonu mağaza seçiliyken de görünür, açık sayfaya götürür; günler ve retler orada", async () => {
    const dun = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const ret = { at: new Date().toISOString(), status: 400, error: "invalid", date: dun, field: "z", zNo: null, sentZNo: null, clearedAt: null };
    const key = stateKeysOf("nairobi").write;
    const { writeAsilposSwitchDay } = await import("../src/server/asilpos/admin");
    await writeAsilposSwitchDay(db, { id: adminId, name: "Yönetici", email: "yonetici@ornek.com", role: "admin" } as never, "nairobi", dun, dun);
    await db.insert(s.integrationState).values({ key, value: { rejections: { [dun]: ret } } });
    try {
      for (const sube of ["nairobi", null]) {
        await oturum(sube);
        const rows = (await notifications.loadPanelNotifications()).filter((n) => n.title.includes("gün sonu alınamadı"));
        assert.deepEqual(rows.map((n) => n.href), ["/panel/subeler/nairobi#asilpos"], sube ?? "Tümü");
        assert.ok(ekranParadaAcik(rows[0].href, "KES", KES[0]), "götürdüğü sayfa bu para biriminde açık");
      }
      await oturum("nairobi");
      const { SubeKasaDurumu } = await import("../src/app/panel/subeler/[id]/kasa-durumu");
      const yazi = metin(await SubeKasaDurumu({ branchId: "nairobi" }));
      assert.match(yazi, /reddedildi/);
      assert.doesNotMatch(yazi, /₺|KDV/);
    } finally {
      await db.delete(s.integrationState).where(eq(s.integrationState.key, key));
      await db.delete(s.branchSettings).where(eq(s.branchSettings.branchId, "nairobi"));
    }
  });

  test("zil: şube kütüğü bir kez okunur (Tümü, Tuzla, Nairobi)", async () => {
    const client = db.$client as unknown as { unsafe: (q: string, ...rest: unknown[]) => unknown };
    for (const sube of [null, "tuzla", "nairobi"]) {
      await oturum(sube);
      const unsafe = client.unsafe;
      const kutuk: string[] = [];
      client.unsafe = (q: string, ...rest: unknown[]) => {
        // Kütüğün okuması (src/server/branches.ts kutukSatirlari): bütün şubeler, sıralı
        if (/\bfrom "branches"\s+order by/.test(q)) kutuk.push(new Error().stack?.split("\n").slice(2, 14).join("\n") ?? "");
        return unsafe.call(client, q, ...rest);
      };
      try {
        const rows = await notifications.loadPanelNotifications();
        assert.ok(Array.isArray(rows), "zil okunamadı");
      } finally {
        client.unsafe = unsafe;
      }
      assert.equal(kutuk.length, 1, `${sube ?? "Tümü"}: kütük ${kutuk.length} kez okundu\n${kutuk.join("\n---\n")}`);
    }
  });
});
