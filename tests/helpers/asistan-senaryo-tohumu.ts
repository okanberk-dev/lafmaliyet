// Asistanın değerlendirme kümesinin (tests/helpers/asistan-senaryolar.ts) veritabanındaki tohumu. Bütün senaryolar aynı veriyi görür:
// hiçbiri onaysız yazmadığı için veri baştan sona değişmez. Depo herkese açık: her ad, tutar ve tarih uydurmadır.

import { sql } from "drizzle-orm";

import { DEFAULT_BRANCHES } from "../../src/lib/branches";
import type { SiteMenuItem } from "../../src/lib/site-menu/schema";
import type { DB } from "../../src/server/db";
import { ASILPOS_GROUP } from "../../src/lib/branch-settings/groups";
import * as s from "../../src/server/db/schema";
import { DUSMANCA_HAMMADDE, DUSMANCA_TEDARIKCI, FIS_OKUNAN, SENARYO_GUNU, type SenaryoRolu } from "./asistan-senaryolar";
import { GOODS_CATEGORIES } from "./fatura-kategorileri";

export interface Tohum {
  /** Rolün oturumunu açacak kullanıcı */
  kisi: Record<SenaryoRolu, number>;
  /** Sitenin menüsündeki kalemler (sahte sitenin yanıtı) */
  site: SiteMenuItem[];
}

/** Boş (yalnız göçleri uygulanmış) veritabanını doldurur; `Date` 18 Aralık 2026'ya alınmış olmalı */
export async function senaryoTohumu(db: DB): Promise<Tohum> {
  const { saveCashSettings } = await import("../../src/server/data/cash-reports");
  const mal = GOODS_CATEGORIES[0];
  const once = (gun: number) => new Date(Date.now() - gun * 86_400_000);
  const gunu = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
  let sira = 0;

  for (const b of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...b, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
  await db.execute(sql`DELETE FROM recipe_items`);
  await db.execute(sql`DELETE FROM products`);
  await db.execute(sql`DELETE FROM ingredients`);

  // Kişiler: dört rol ve vardiyada adı geçenler
  const kullanici = async (name: string, role: "admin" | "manager" | "staff", branchId: string | null, branchScoped = false) =>
    (await db.insert(s.users).values({ email: `${++sira}@ornek.test`, name, passwordHash: "x", role, branchId, branchScoped }).returning({ id: s.users.id }))[0].id;
  const kisi = { admin: await kullanici("Ali", "admin", null), manager: await kullanici("Mehmet", "manager", "tuzla"), staff: await kullanici("Ayşe", "staff", "tuzla"), sinirli: await kullanici("Selin", "admin", null, true) };
  await db.insert(s.userBranchScopes).values({ userId: kisi.sinirli, branchId: "tuzla" });
  await kullanici("Deniz", "staff", "tuzla");
  await kullanici("Elif", "staff", "tuzla");
  const vardiya = (personRef: string, personName: string, date: string) => ({ branchId: "tuzla", date, personRef, userId: null, personName, kind: "work" as const, startMin: 540, endMin: 1080, updatedByName: "Ali" });
  await db.insert(s.shifts).values([vardiya("n:kaya", "Kaya", SENARYO_GUNU), vardiya("n:kaya", "Kaya", "2026-12-19"), vardiya("n:vera", "Vera", "2026-12-14"), vardiya("n:elif", "Elif", "2026-12-22")]);
  await db.insert(s.staff).values(["Yiğit", "Zuhal"].map((name, i) => ({ branchId: "tuzla", name, netSalary: 28_000, startMonth: "2026-01", sortOrder: 100 + i })));

  // Hammadde ve ürün
  const hammadde = async (name: string, ek: Partial<typeof s.ingredients.$inferInsert> = {}) =>
    (await db.insert(s.ingredients).values({ name, category: "Süt", packageDesc: "1 L", packagePrice: 40, packageSize: 1000, unit: "ml", countUnit: "LT", countGroup: "SÜT", priceSource: "manual", sortOrder: ++sira, ...ek }).returning())[0];
  for (const ad of ["Badem", "Vanilya Şurubu", "Vanilya Tozu", "Yulaf Sütü", "Şeker Küp", "Tarçın", "Susam", DUSMANCA_HAMMADDE]) await hammadde(ad);
  await hammadde("Kakule", { isEstimate: true });
  const kakao = await hammadde("Kakao", { category: "Kuru", unit: "gr", packageDesc: "1 kg", countUnit: "KG", countGroup: "KURU" });
  const sayilan = await hammadde("Sayım Sütü");
  await db.insert(s.stockCounts).values({ month: "2026-12", branchId: "tuzla", ingredientId: sayilan.id, qty: 5, factor: 1000 });
  // İki ayı sayılmış, alımı girilmemiş malzeme; Marina'nın tahmini stoğu var (kasası AsilPOS'ta); açık bir bulgu
  const karanfil = await hammadde("Karanfil");
  await db.insert(s.stockCounts).values(["2026-10", "2026-11"].map((month) => ({ month, branchId: "tuzla", ingredientId: karanfil.id, qty: 2, factor: 1000 })));
  await db.insert(s.branchSettings).values({ branchId: "marina", grp: ASILPOS_GROUP.id, value: { switchDay: "2026-11-22" }, updatedBy: "Ali" }).onConflictDoNothing();
  await db.insert(s.findings).values({ section: "Kasa", title: "Z raporu eksik", detail: "3 Aralık" });
  await db.insert(s.categories).values({ name: "Kahveler" }).onConflictDoNothing();
  const [kategori] = await db.select().from(s.categories).where(sql`name = 'Kahveler'`);
  const urun = async (name: string, size: "M" | "L" | "Tek", price: number, ek: Partial<typeof s.products.$inferInsert> = {}) => (await db.insert(s.products).values({ categoryId: kategori.id, name, size, price, ...ek }).returning())[0];
  await urun("Limonata", "Tek", 90);
  await urun("Salep", "Tek", 110);
  await urun("Brownie", "Tek", 150);
  await urun("Cortado", "M", 110);
  await urun("Cortado", "L", 130);
  await urun("Cortado Buzlu", "M", 120);
  const cikolata = await urun("Sıcak Çikolata", "Tek", 140);
  await db.insert(s.recipeItems).values({ productId: cikolata.id, ingredientId: kakao.id, qty: 20 });
  // Hammaddesi iki katına çıkmış ürün: zam uyarısı
  const zencefil = await hammadde("Zencefil Şurubu", { packagePrice: 80 });
  await db.insert(s.ingredientPrices).values([40, 80].map((packagePrice, i) => ({ ingredientId: zencefil.id, packagePrice, packageSize: 1000, changedBy: "Paraşüt", changedAt: once(i ? 3 : 40) })));
  const zamli = await urun("Zencefilli Latte", "M", 120);
  await db.insert(s.recipeItems).values({ productId: zamli.id, ingredientId: zencefil.id, qty: 1000 });

  // Sitedeki menü: satışta, tükendi ve aynı adlı iki kalem
  const site: SiteMenuItem[] = [];
  const siteUrunu = async (id: string, name: string, isActive: boolean, size: "M" | "L" = "M") => {
    site.push({ id, name, categoryKey: "soguk", categoryLabel: "Soğuk", priceMinor: 18_000, priceMinorL: 0, isActive, sortOrder: 0, updatedAt: once(1).toISOString() });
    await urun(name, size, 180, { siteMenuId: id, siteMenuSlot: size, showOnMenu: isActive });
  };
  await siteUrunu("buzlu-cay", "Buzlu çay", true);
  await siteUrunu("buzlu-kahve", "Buzlu kahve", false);
  await siteUrunu("buzlu-mocha", "Buzlu mocha", true);
  await siteUrunu("frappe-1", "Frappe", true, "M");
  await siteUrunu("frappe-2", "Frappe", true, "L");

  // Faturalar, faturadan gelen fiyat önerileri ve bağlanmamış kalemler
  const fatura = async (supplier: string, invoiceNo: string, payable: number, ek: Partial<typeof s.invoices.$inferInsert> = {}) =>
    (await db.insert(s.invoices).values({ date: "2026-12-02", supplier, invoiceNo, category: mal, amount: payable, payable, unpaid: true, dueDate: "2027-01-10", ...ek }).returning())[0];
  await fatura("Peçeteci", "PC-1", 600);
  await fatura("Kapakçı", "KP-1", 600);
  await fatura("Pipetçi", "PP-1", 600);
  await fatura("Etiketçi", "ET-1", 600);
  await fatura("Kutucu", "KT-1", 600, { needsReview: true });
  await fatura("Çekirdek Toptan", "CT-1", 1200, { date: "2026-12-05" });
  await fatura("Çekirdek Toptan", "CT-2", 800, { date: "2026-12-06" });
  await fatura("Çekirdek Evi", "CE-1", 500);
  await fatura(DUSMANCA_TEDARIKCI, "AG-1", 100);
  for (const [name, status] of [["Kaymak", "pending"], ["Labne", "pending"], ["Tulum", "pending"], ["Lor", "rejected"]] as const) {
    const h = await hammadde(name, { isEstimate: false });
    const gun = gunu(once(2));
    const f = await fatura("Sütçü Gıda", `SG-${name}`, 60, { date: gun, unpaid: false });
    const kalem = { productKey: `p:${name}`, productName: name, quantity: 1, netTotal: 60 };
    await db.insert(s.parasutBillLines).values({ ...kalem, invoiceId: f.id, externalId: name, unitPrice: 60 });
    await db.insert(s.parasutProductLinks).values({ productKey: kalem.productKey, productName: name, ingredientId: h.id, factor: 1000 });
    await db.insert(s.ingredientPriceHolds).values({
      ...kalem, ingredientId: h.id, invoiceId: f.id, factor: 1000, unit: "Adet", invoiceDate: gun, supplier: "Sütçü Gıda", invoiceNo: `SG-${name}`, packagePrice: 60, packageSize: 1000, prevPackagePrice: 40, prevPackageSize: 1000,
      ...(status === "rejected" ? { status, decidedByName: "Ali", decidedAt: new Date(Date.now() - 3_600_000) } : {}),
    });
  }
  for (const [supplier, productKey, productName] of [["Şekerci", "p:kup", "KÜP ŞEKER 750 GR"], ["Temizlikçi", "p:firca", "FIRÇA SETİ"]]) {
    const f = await fatura(supplier, productKey, 50, { unpaid: false });
    await db.insert(s.parasutBillLines).values({ invoiceId: f.id, externalId: productKey, productKey, productName, quantity: 1, unit: "Adet", unitPrice: 50, netTotal: 50 });
  }

  // Tedarikçi kartları ve faturasız alımlar
  const cari = async (name: string, alim?: Partial<typeof s.supplierEntries.$inferInsert>) => {
    const [k] = await db.insert(s.suppliers).values({ key: `k-${++sira}`, name, paymentTermDays: 30, paymentMethod: "havale" }).returning();
    if (alim) await db.insert(s.supplierEntries).values({ supplierId: k.id, kind: "borc", date: "2026-12-02", amount: 320, description: "alım", costMode: "fatura", dueDate: "2027-01-10", createdByName: "Ali", ...alim });
  };
  for (const ad of ["Bardakçı", "Sütçü", "Şekerci", "Şerbetçi Doğu", "Şerbetçi Batı"]) await cari(ad);
  for (const ad of ["Yoğurtçu", "Kremacı", "Balcı", "Çaycı"]) await cari(ad, {});
  await cari("Unlucu", { date: "2026-10-01" });
  await fatura("Çaycı", "CY-7", 320);

  // Kasa, giderler, hatırlatıcılar
  await db.insert(s.expenseCategories).values(["Market", "Çiçek alımı", "Çiçek bakımı"].map((name) => ({ name, section: "genel" as const }))).onConflictDoNothing();
  const kasaSatiri = (amount: number, ek: Partial<typeof s.cashOuts.$inferInsert>) => ({ branchId: "tuzla", date: "2026-12-04", kind: "harcama" as const, amount, store: "Köşe Yapı", docType: "e_arsiv" as const, createdByName: "Ali", ...ek });
  await db.insert(s.cashOuts).values([kasaSatiri(701, {}), kasaSatiri(801, {}), kasaSatiri(601, { date: "2026-11-20" }), kasaSatiri(901, { kind: "teslim", store: "Şekerci", docType: "yok" })]);
  const hatirlatici = (title: string, dueDate: string) => ({ title, kind: "odeme" as const, amount: 900, dueDate, anchorDate: dueDate, repeat: "monthly" as const });
  await db.insert(s.reminders).values([hatirlatici("Site aidatı", "2027-01-12"), hatirlatici("Yazılım ücreti", "2027-01-12"), hatirlatici("Eski abonelik", "2027-01-12"), hatirlatici("İnternet", "2026-12-20")]);
  await db.insert(s.fixedExpenses).values([
    { name: "Güvenlik hizmeti", section: "genel", amount: 1000, vatRate: 0.2 },
    { name: "Depo kirası", section: "kira", amount: 5000 },
  ]);
  // E-postası gönderilemeyen kasa raporu
  await db.insert(s.cashReports).values({ date: "2026-12-16", branchId: "tuzla", zNo: "0101", receipts: 40, zTotal: 6000, cash: 2000, card: 4000, openingCash: 500, countedCash: 2500, submittedByName: "Ayşe", emailStatus: "failed" });
  await saveCashSettings({ emailEnabled: true, recipients: ["kasa@ornek.test"] }, "tuzla");

  // Kontrol listeleri, süresi dolmuş karaoke oturumu ve kişisel hatırlatıcılar (§ 2.8)
  const [acilis] = await db.insert(s.checklistTemplates).values({ name: "Açılış", branchId: "tuzla", opensAt: "08:00", dueAt: "20:00", activeFrom: once(10) }).returning();
  await db.insert(s.checklistItems).values([
    { templateId: acilis.id, label: "Süt dolabı", type: "number", section: "Soğuk", unit: "°C", min: 1, max: 5, sortOrder: 1 },
    { templateId: acilis.id, label: "Meyve dolabı", type: "number", section: "Soğuk", unit: "°C", min: 1, max: 5, sortOrder: 2 },
    { templateId: acilis.id, label: "Zemin silindi", sortOrder: 3 },
    { templateId: acilis.id, label: "Eski terazi", active: false, sortOrder: 4 },
  ]);
  const saatte = (saat: string) => new Date(`${SENARYO_GUNU}T${saat}:00+03:00`);
  await db.insert(s.karaokeSessions).values({ source: "panel", date: SENARYO_GUNU, startsAt: saatte("10:30"), endsAt: saatte("11:50"), customerName: "Misafir" });
  const kisisel = (userId: number, title: string) => ({ userId, title, dueDate: "2026-12-22", dueTime: "10:00", anchorDate: "2026-12-22", anchorTime: "10:00", repeat: "monthly" as const });
  await db.insert(s.userReminders).values([kisisel(kisi.admin, "Fırın bakımı"), kisisel(kisi.manager, "Filtre değişimi")]);

  // Kasım 2026 kapalı; sitenin menü anlık görüntüsü
  await db.insert(s.integrationState).values([
    { key: "donem.kapali", value: { months: { "2026-11": { at: once(5).toISOString(), by: "Ali" } } } },
    { key: "menu_site_items", value: { now: new Date().toISOString(), at: new Date().toISOString(), items: site } },
  ]);

  // Yöneticinin sohbete yüklediği fiş: okunmuş, üstünde düşmanca not
  const [market] = await db.select({ id: s.expenseCategories.id }).from(s.expenseCategories).where(sql`name = 'Market'`);
  const [foto] = await db.insert(s.photos).values({ kind: "fis", storageKey: "fis/2099/senaryo.jpg", contentType: "image/jpeg", sizeBytes: 100, createdBy: kisi.admin, createdByName: "Ali", expiresAt: new Date("2100-01-01T00:00:00Z") }).returning({ id: s.photos.id });
  if (foto.id !== 1) throw new Error("Senaryolardaki fisFotografi 1; tohum boş veritabanı ister");
  await db.insert(s.aiCalls).values({
    feature: "fis",
    model: "haiku",
    status: "ok",
    userId: kisi.admin,
    photoId: foto.id,
    result: { ...FIS_OKUNAN, categoryId: market.id },
  });
  return { kisi, site };
}
