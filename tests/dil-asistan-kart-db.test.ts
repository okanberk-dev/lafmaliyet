// Onay kartının dili gerçek Postgres'te (docs/DIL.md › Onay kartları): aynı istek iki dilde aynı işi hazırlar. Kayda
// giden (girdi, plan, önceki değer, şube), kartın sayıları, uyarı sayısı ve bayrakları dile bakmaz; yalnız sözler değişir.
// Bir dilde hazırlanan kart öteki dilde onaylanır, bir kez yazılır; yeniden yazılan tutar kartın dilinde okunur.
// Claude'a istek gitmez; oturum ve next/cache taklit edilir.
//
// DIL_KART_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını (lm_dil_kart_<pid>) açar.
// Çalıştırma: DIL_KART_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/dil-asistan-kart-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { KartReddi, kisiyeRet, QuestionError } from "../src/lib/assistant/ask";
import type { OpName } from "../src/lib/assistant/op-specs";
import { confirmAmountsOf, kartDili, lineText, type OpCard } from "../src/lib/assistant/ops";
import { elleGeriYolu } from "../src/lib/assistant/plan-card";
import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { ALL_BRANCHES, DEFAULT_BRANCHES } from "../src/lib/branches";
import { shiftMonth } from "../src/lib/calc/engine";
import type { Dil } from "../src/lib/dil";
import { ToolInputError } from "../src/lib/mcp/answers/common";
import { businessDate } from "../src/lib/cash-report";
import { addDays, FIXED_REMINDER_NOTE, todayTR } from "../src/lib/reminders";
import { weekStart } from "../src/lib/vardiya";
import * as s from "../src/server/db/schema";
import { ikiOnayli } from "./helpers/asistan-onay";
import { dalCapabilities } from "./helpers/dal-stub";
import { GOODS_CATEGORIES } from "./helpers/fatura-kategorileri";

const SERVER_URL = process.env.DIL_KART_TEST_DATABASE_URL;
const DB_NAME = `lm_dil_kart_${process.pid}`;

const TURKCE = /[çğıöşüÇĞİÖŞÜ]|\b(ve|ile|kart|onay|fiyat|tutar|yok|var|hafta|gelir|olan|ayda)\b/;
/** Metindeki sayılar, yazım farkı olmadan ("1.250,50" ile "1,250.50" aynı) */
const sayilar = (x: string) => (x.replace(/(\d)[.,](?=\d)/g, "$1").match(/\d+/g) ?? []).sort();
/** Kartın kişiye görünen bütün sözleri */
const sozler = (c: OpCard): string[] => [c.title, c.subject ?? "", c.undo ?? "", ...c.warnings, ...c.lines.flatMap((l) => [l.label, lineText(l)]), ...(c.money ?? []).map((m) => m.label), ...confirmAmountsOf(c).map((a) => a.label)];

describe("onay kartı iki dilde aynı işi hazırlar", { skip: !SERVER_URL && "DIL_KART_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let plan: typeof import("../src/server/assistant-ops/plan");
  let confirm: typeof import("../src/server/assistant-ops/confirm");
  /** İsteği yapanın panel dili (kartın çağırdığı eylemler kendi iletisini bu dilde kurar) */
  let istek: Dil = "tr";
  const realFetch = globalThis.fetch;
  const me = { id: 0, name: "Robin Admin", role: "admin" as const };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "dil-kart-testi-icin-en-az-otuz-iki-karakterlik-anahtar", RESEND_API_KEY: "sahte-test-anahtari" });
    // Tek dış istek kasa raporunun e-postası: ileti gitmez, sağlayıcı kabul etti sayılır
    globalThis.fetch = (async () => Response.json({ id: "ileti" })) as typeof fetch;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {} });
    const kisi = async () => ({ ...me, branchId: null, locale: istek });
    stub(require.resolve("../src/server/auth/dal"), { requireAdmin: kisi, requireUser: kisi, ...dalCapabilities(kisi), getCurrentUser: kisi });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.branches).values(DEFAULT_BRANCHES.map((b) => ({ ...b }))).onConflictDoNothing();
    const [u] = await db.insert(s.users).values({ email: "yonetici@ornek.com", name: me.name, passwordHash: "x", role: "admin" }).returning({ id: s.users.id });
    me.id = u.id;
    await db.insert(s.users).values({ email: "personel@ornek.com", name: "Sam Reed", passwordHash: "x", role: "staff", branchId: "tuzla" });
    plan = await import("../src/server/assistant-ops/plan");
    confirm = ikiOnayli(await import("../src/server/assistant-ops/confirm"));

    const [milk] = await db.insert(s.ingredients).values({ name: "Whole Milk", category: "Süt", packageDesc: "1 L", packagePrice: 1040.5, packageSize: 1000, unit: "ml", countUnit: "LT", countGroup: "SÜT", priceSource: "manual", sortOrder: 1 }).returning();
    const [kakao] = await db.insert(s.ingredients).values({ name: "Cocoa", category: "Kuru", packageDesc: "1 kg", packagePrice: 400, packageSize: 1000, unit: "gr", sortOrder: 2 }).returning();
    const [cat] = await db.insert(s.categories).values({ name: "Coffee" }).returning();
    const [mocha] = await db.insert(s.products).values({ categoryId: cat.id, name: "Mocha", size: "M", price: 1110 }).returning();
    await db.insert(s.products).values([
      { categoryId: cat.id, name: "Mocha", size: "L", price: 1310 },
      { categoryId: cat.id, name: "Cheesecake", size: "Tek", price: 150 },
    ]);
    await db.insert(s.recipeItems).values({ productId: mocha.id, ingredientId: milk.id, qty: 180 });
    await db.insert(s.suppliers).values({ name: "Packaging Co", key: "packaging co" });
    await db.insert(s.invoices).values({ date: "2026-11-01", supplier: "Packaging Co", invoiceNo: "INV1", category: GOODS_CATEGORIES[2], amount: 5000, payable: 5000, unpaid: true });
    await db.insert(s.expenseCategories).values({ name: "Stationery", section: "genel" });
    await db.insert(s.reminders).values({ title: "Power bill", kind: "fatura", amount: 1250.5, dueDate: todayTR(), anchorDate: todayTR(), repeat: "monthly", branchId: "tuzla" });
    await db.insert(s.fixedExpenses).values([
      { name: "Internet line", section: "faturalar", amount: 1250.5, startMonth: "2026-01", branchId: "tuzla" },
      { name: "Cleaning service", section: "genel", amount: 900, startMonth: "2026-01" },
      { name: "Old line", section: "genel", amount: 300, startMonth: "2026-01", endMonth: "2026-09", active: false, branchId: "tuzla" },
    ]);
    await db.insert(s.reminders).values({ title: "Internet line", kind: "fatura", amount: 1500.6, dueDate: addDays(todayTR(), 3), anchorDate: addDays(todayTR(), 3), repeat: "monthly", note: FIXED_REMINDER_NOTE });
    await db.insert(s.cashReports).values({ date: addDays(businessDate(), -1), branchId: "tuzla", zNo: "1", receipts: 1, zTotal: 100, cash: 100, card: 0, openingCash: 0, countedCash: 100, submittedByName: "Sam Reed", emailStatus: "failed" });
    await (await import("../src/server/data/cash-reports")).saveCashSettings({ emailEnabled: true, recipients: ["till@ornek.com"] }, "tuzla");
    // Marina'nın tahmini stoğu var; Cocoa iki geçmiş ayda sayılmış, alımı girilmemiş
    await db.insert(s.branchSettings).values({ branchId: "marina", grp: ASILPOS_GROUP.id, value: { switchDay: "2026-11-22" }, updatedBy: "test" });
    const buAy = todayTR().slice(0, 7);
    await db.insert(s.stockCounts).values([-2, -1].map((n) => ({ month: shiftMonth(buAy, n), ingredientId: kakao.id, qty: 900, branchId: "tuzla" })));
    // Kontrol listesi: gün boyu açık, bir maddesi kaldırılmış (§ 2.8)
    const [liste] = await db.insert(s.checklistTemplates).values({ name: "Morning", branchId: "tuzla", opensAt: "08:00", dueAt: "20:00", activeFrom: new Date("2026-12-01T06:00:00Z") }).returning();
    await db.insert(s.checklistItems).values([
      { templateId: liste.id, label: "Milk fridge", type: "number", unit: "°C", min: 1, max: 5, sortOrder: 1 },
      { templateId: liste.id, label: "Floor swept", sortOrder: 2 },
      { templateId: liste.id, label: "Old scale", sortOrder: 3, active: false },
    ]);
    await db.insert(s.staff).values({ branchId: "tuzla", name: "Dana Kay", netSalary: 28_000, startMonth: "2026-01", sortOrder: 1 });
  });

  after(async () => {
    globalThis.fetch = realFetch;
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const onayla = (kart: OpCard, dil: Dil, tutarlar: string[] = []) => {
    istek = dil;
    return confirm.confirmOp(me, kart.id, undefined, tutarlar, dil);
  };
  const open = (name: OpName, input: unknown, dil?: Dil, scope: string = "tuzla") => plan.planOp(me, name, input, { scope, ...(dil ? { dil } : {}) });
  const satir = async (id: string) => (await db.select().from(s.assistantOps).where(eq(s.assistantOps.id, id)))[0];
  const hata = async (p: Promise<unknown>) => p.then(() => assert.fail("kart açıldı"), (e: unknown) => e);
  /** Çift onayda yazılan tutar, kartın kendi yazımıyla */
  const yaz = (c: OpCard) => confirmAmountsOf(c).map((a) => a.amount.toLocaleString(kartDili(c) === "en" ? "en-GB" : "tr-TR", { maximumFractionDigits: 2 }));

  const pazartesi = weekStart(addDays(todayTR(), 7));
  const gun = (i: number) => addDays(pazartesi, i);
  const BU_AY = todayTR().slice(0, 7);
  const ISLER: [OpName, unknown][] = [
    ["hammadde_fiyati_degistir", { hammadde: "whole milk", paketFiyati: 1250.5, not: "Yeni fatura fiyatı" }],
    ["urun_fiyati_degistir", { urun: "Mocha", boy: "M", yeniFiyat: 1200 }],
    ["harcama_ekle", { kategori: "Stationery", tutar: 1240.75, tarih: todayTR(), odemeSekli: "kart", aciklama: "Kalem ve defter" }],
    ["harcama_ekle", { kategori: "Stationery", tutar: 60, tarih: todayTR(), sube: "işletme geneli" }],
    ["kasadan_cikan_ekle", { sube: "Tuzla", tur: "harcama", tutar: 85.5, yer: "Market", belge: "fis", kategori: "Stationery", harcamalaraYaz: true }],
    ["hatirlatici_ekle", { baslik: "Rent", tur: "kira", tutar: 25_000, ilkTarih: addDays(todayTR(), 12), tekrar: "monthly", sube: "Tuzla" }],
    ["hatirlatici_odendi", { hatirlatici: "power bill" }],
    ["tedarikci_odemesi_ekle", { tedarikci: "Packaging Co", tutar: 1250.5, tarih: todayTR(), odemeSekli: "havale", dagitim: "otomatik" }],
    ["fatura_odendi", { tedarikci: "Packaging Co", faturaNo: "INV1", durum: "odendi", odemeSekli: "havale" }],
    ["zayi_ikram_ekle", { sube: "Marina", tur: "zayi", urun: "Cheesecake", miktar: 2 }],
    ["mal_girisi_ekle", { sube: "Tuzla", hammadde: "Whole Milk", miktar: 12 }],
    ["vardiya_hucre_yaz", { sube: "Tuzla", kisi: "Sam Reed", gunler: [{ gun: gun(4), metin: "10-18" }, { gun: gun(6), metin: "izin" }] }],
    ["vardiya_hafta_yaz", { sube: "Tuzla", kisiler: [{ kisi: "Sam Reed", gunler: [{ gun: gun(1), metin: "9-17" }, { gun: gun(2), metin: "izin" }] }] }],
    ["vardiya_hafta_kopyala", { sube: "Tuzla", kaynakHafta: gun(0), hedefHafta: gun(8) }],
    ["vardiya_gun_bosalt", { sube: "Tuzla", gun: gun(1) }],
    ["personel_ise_giris", { kisi: "Alex Stone", tur: "tam_zamanli", netMaas: 31_250.5, ekOdeme: 1750 }],
    ["personel_ucret_degistir", { kisi: "Dana Kay", netMaas: 32_000, kapsam: "bu_aydan_itibaren" }],
    ["personel_bitis_ayi", { kisi: "Dana Kay", sonAy: todayTR().slice(0, 7) }],
    ["recete_degisikligi_oner", { urun: "Mocha", boy: "M", hammadde: "Cocoa", miktar: 15 }],
    ["sayim_miktari", { sube: "Tuzla", hammadde: "Whole Milk", miktar: 12 }],
    ["aylik_ayar_degistir", { ayar: "fire_payi", deger: 4, kapsam: "bu_aydan_itibaren" }],
    // Nakit planı, ay kayıtları, sabit gider, yatırım ve kasa e-postası (T25)
    ["nakit_bakiye", { tutar: 12_500.75 }],
    ["nakit_bakiye", { tutar: 14_000 }],
    ["nakit_tahmin_kalemi", { kalem: "Cleaning service", katilsin: false }],
    ["hakedis_ay_kaydi", { kanal: "multinet", ay: BU_AY, tutar: 4300, gun: todayTR(), satis: 5100 }],
    ["gelir_gider_hucresi", { ay: BU_AY, satir: "su", tutar: 640.5, aciklama: "Meter reading" }],
    ["gelir_gider_hucresi", { ay: BU_AY, satir: "su", tutar: 700 }],
    ["ay_notu", { ay: BU_AY, aciklama: "Two days without power" }],
    ["sabit_gider_kaydet", { kayit: "Internet line", tutar: 1450, ad: "Fibre line", ay: BU_AY }],
    ["sabit_gider_kaydet", { ad: "Alarm", bolum: "genel", donem: "yillik", tutar: 2400, sube: "Tuzla" }],
    ["sabit_gider_bitir", { kayit: "Old line", ay: null }],
    ["sabit_gider_bitir", { kayit: "Old line", ay: BU_AY }],
    ["yatirim_kaydi", { ad: "Display fridge", tutar: 7200, tarih: BU_AY, sube: "Tuzla" }],
    ["yatirim_kaydi", { kayit: "Display fridge", tutar: 7300 }],
    ["kasa_epostasini_yeniden_gonder", { gun: addDays(businessDate(), -1) }],
    // Kritik eşik, faturanın şubesi, alım yok ve bulgular (T25)
    ["kritik_stok_esigi", { hammadde: "whole milk", esik: 2.5, sube: "Marina" }],
    ["kritik_stok_esigi", { hammadde: "whole milk", esik: 4, sube: "Marina" }],
    ["faturanin_geldigi_sube", { tedarikci: "Packaging Co", sube: "Marina" }],
    ["faturanin_geldigi_sube", { tedarikci: "Packaging Co", sube: "işletme geneli" }],
    ["alim_yok_isaretle", { hammadde: "Cocoa", ay: shiftMonth(BU_AY, -1) }],
    ["bulgu_yaz", { baslik: "Till gap", ayrinti: "Second week" }],
    ["bulgu_yaz", { bulgu: "Till gap", bolum: "Kasa", ayrinti: "Third week" }],
    ["bulgu_cozuldu", { bulgu: "Till gap", cozuldu: true }],
    // Kontrol listeleri, karaoke sayacı ve kişisel hatırlatıcı (T25, § 2.8)
    ["kontrol_maddesi_yanitla", { madde: "Milk fridge", deger: 4 }],
    ["kontrol_maddesi_yanitla", { madde: "Milk fridge", deger: 9, aciklama: "Door left open" }],
    ["kontrol_maddesi_yanitla", { madde: "Floor swept", durum: "sorun", aciklama: "Spill by the door" }],
    ["kontrol_listesi_ac", { ad: "Evening", acilis: "19:00", bitis: "23:00", gunler: [1, 5], sube: "bütün şubeler" }],
    ["kontrol_listesi_duzenle", { liste: "Morning", bitis: "19:30", personel: false, gunler: [1, 2, 3, 4, 5, 6] }],
    ["kontrol_maddesi_kaydet", { liste: "Morning", ad: "Ice maker", tur: "olcum", birim: "°C", enCok: -2, bolum: "Cold" }],
    ["kontrol_maddesi_kaydet", { liste: "Morning", madde: "Floor swept", ipucu: "Under the bar too", zorunlu: false }],
    ["kontrol_maddesi_tasi", { liste: "Morning", madde: "Milk fridge", yon: "asagi" }],
    ["kontrol_maddesi_geri_ekle", { liste: "Morning", madde: "Old scale" }],
    ["kontrol_listesi_etkinlik", { liste: "Morning", etkin: false }],
    ["karaoke_sayaci_baslat", { sure: 60, kisi: 5 }],
    ["karaoke_uzat", { sure: 15 }],
    ["karaoke_bitir", {}],
    ["hatirlaticim_kaydet", { baslik: "Call the plumber", tarih: addDays(todayTR(), 4), saat: "10:00", tekrar: "aylik", aciklama: "Sink leaks" }],
    ["hatirlaticim_kaydet", { hatirlatici: "Call the plumber", tarih: addDays(todayTR(), 5), ses: "yok" }],
    ["hatirlaticim_ertele", { hatirlatici: "Call the plumber", kadar: "gun" }],
    ["hatirlaticim_tamamla", { hatirlatici: "Call the plumber" }],
  ];

  for (const [i, [ad, girdi]] of ISLER.entries())
    test(`${ad} (${i + 1}): iki kart aynı kaydı taşır; ${i % 2 ? "Türkçe kart İngilizce" : "İngilizce kart Türkçe"} panelde bir kez onaylanır`, async () => {
      const tr = await open(ad, girdi);
      const en = await open(ad, girdi, "en");
      const [a, b] = [await satir(tr.id), await satir(en.id)];
      const plani = (r: typeof a) => {
        const { args, before: onceki } = r.preview as { args: unknown; before: unknown };
        return { tool: r.tool, input: r.input, branch: r.branch, args, onceki };
      };
      assert.deepEqual(plani(b), plani(a), "kayda giden dile bakmaz");
      assert.equal("dil" in tr, false, "Türkçe kartın kaydı eskisi gibi");
      assert.equal(kartDili(en), "en");

      const { lines, warnings, money, ...bayrak } = tr;
      assert.equal(en.lines.length, lines.length);
      en.lines.forEach((l, k) => {
        assert.deepEqual([l.danger, l.personal, l.from === undefined], [lines[k].danger, lines[k].personal, lines[k].from === undefined], `${l.label} | ${lines[k].label}`);
        assert.deepEqual(sayilar(lineText(l)), sayilar(lineText(lines[k])), `${lineText(l)} | ${lineText(lines[k])}`);
      });
      assert.equal(en.warnings.length, warnings.length, JSON.stringify([en.warnings, warnings]));
      en.warnings.forEach((w, k) => assert.deepEqual(sayilar(w), sayilar(warnings[k]), `${w} | ${warnings[k]}`));
      assert.deepEqual((en.money ?? []).map((m) => m.delta), (money ?? []).map((m) => m.delta));
      assert.deepEqual(confirmAmountsOf(en).map((x) => x.amount), confirmAmountsOf(tr).map((x) => x.amount));
      assert.deepEqual([en.effects, en.undoable, en.note, sayilar(en.subject ?? "")], [bayrak.effects, bayrak.undoable, bayrak.note, sayilar(bayrak.subject ?? "")]);
      if (!en.undoable) assert.deepEqual([elleGeriYolu(ad, "en"), elleGeriYolu(ad, "tr")], [en.undo, tr.undo], "elle geri alma yolu iki dilde bulunur");
      for (const x of sozler(en)) assert.doesNotMatch(x.replace(/Kalem ve defter|Paraşüt|Marina|Tuzla/g, ""), TURKCE);

      const [kart, dil, oteki]: [OpCard, Dil, OpCard] = i % 2 ? [tr, "en", en] : [en, "tr", tr];
      await confirm.cancelOp(me, oteki.id, undefined, dil);
      const ilk = await onayla(kart, dil, yaz(kart));
      assert.equal(ilk.status, "done", ilk.message);
      assert.equal(((await satir(kart.id)).result as { verify?: { state: string } }).verify?.state, "match", ilk.message);
      if (dil === "en") assert.doesNotMatch(ilk.message.replace(/Marina|Tuzla/g, ""), TURKCE);
      const ikinci = await onayla(kart, dil === "en" ? "tr" : "en", yaz(kart));
      assert.equal(ikinci.status, "refused");
      assert.equal(ikinci.current?.status, "done");
      assert.equal((await satir(oteki.id)).status, "cancelled");
    });

  test("çift onay: tutar kartın dilinde okunur, iki türlü okunan yazım tutmaz; plan tükenmez", async () => {
    const girdi = { tedarikci: "Packaging Co", tutar: 1250, tarih: todayTR(), odemeSekli: "havale", dagitim: "hesapta_beklesin" };
    const en = await open("tedarikci_odemesi_ekle", girdi, "en");
    for (const yazilan of ["1.250", "1.250,00", "125", ""]) {
      const r = await onayla(en, "tr", [yazilan]);
      assert.equal(r.status, "refused", yazilan);
    }
    assert.equal((await satir(en.id)).status, "pending");
    assert.equal((await onayla(en, "tr", ["1,250.00"])).status, "done", "okuyanın dili değil, kartın dili");
    const tr = await open("tedarikci_odemesi_ekle", girdi);
    assert.equal((await onayla(tr, "en", ["1.251"])).status, "refused");
    assert.equal((await onayla(tr, "en", ["1.250"])).status, "done");
  });

  test("planın Geri al'ı: ileti ve kayda yazılan sonuç basanın dilinde, elle geri alınan adımın yolu da", async () => {
    for (const [kartin, basan] of [["tr", "en"], ["en", "tr"]] as const) {
      const adimlar = [
        { islem: "hatirlatici_ekle", girdi: JSON.stringify({ baslik: "Water", tur: "fatura", tutar: 300, ilkTarih: addDays(todayTR(), 9), tekrar: "none", sube: "Tuzla" }) },
        { islem: "harcama_ekle", girdi: JSON.stringify({ kategori: "Stationery", tutar: 45, tarih: todayTR(), odemeSekli: "kart", sube: "Tuzla" }) },
      ];
      const kart = await plan.planSteps(me, { adimlar }, { scope: "tuzla", ...(kartin === "en" ? { dil: "en" as const } : {}) });
      const yapildi = await onayla(kart, basan, yaz(kart));
      assert.equal(yapildi.status, "done", yapildi.message);
      const geri = await confirm.undoOp(me, kart.id, undefined, true, basan);
      assert.equal(geri.status, "undone", geri.message);
      assert.ok(geri.message.endsWith(elleGeriYolu("harcama_ekle", basan)), geri.message);
      assert.ok(!geri.message.includes(elleGeriYolu("harcama_ekle", kartin)), geri.message);
      assert.ok(JSON.stringify((await satir(kart.id)).result).includes(JSON.stringify(geri.message)));
    }
  });

  test("bayat kart: neden basanın dilinde, hiçbir şey yazılmaz", async () => {
    const tr = await open("urun_fiyati_degistir", { urun: "Mocha", boy: "L", yeniFiyat: 1400 });
    await db.update(s.products).set({ price: 1350 }).where(eq(s.products.size, "L"));
    const r = await onayla(tr, "en");
    assert.equal(r.status, "failed");
    assert.doesNotMatch(r.message, TURKCE);
    assert.equal((await db.select().from(s.products).where(eq(s.products.size, "L")))[0].price, 1350);
  });

  test("soru okuyanın dilinde, modele dönen metin iki dilde aynı", async () => {
    const boysuz = { urun: "Mocha", yeniFiyat: 120 };
    const [tr, en] = [await hata(open("urun_fiyati_degistir", boysuz)), await hata(open("urun_fiyati_degistir", boysuz, "en"))];
    assert.ok(tr instanceof QuestionError && en instanceof QuestionError);
    assert.equal(en.message, tr.message);
    assert.notEqual(en.question.text, tr.question.text);
    assert.doesNotMatch(en.question.text, TURKCE);
    // Seçenek olduğu gibi yanıt gider: İngilizce şube sorusunun yanıtı da çözülür
    const subesiz = { kategori: "Stationery", tutar: 10, tarih: todayTR() };
    const soru = await hata(open("harcama_ekle", subesiz, "en", ALL_BRANCHES));
    assert.ok(soru instanceof QuestionError);
    for (const o of soru.question.options) {
      assert.doesNotMatch(o.label, TURKCE);
      const kart = await open("harcama_ekle", { ...subesiz, sube: o.value }, "en", ALL_BRANCHES);
      await confirm.cancelOp(me, kart.id);
    }
  });

  test("panelin açtığı gider kategorisi kartta ve soruda okuyanın diliyle; iki adıyla da aynı kategori seçilir", async () => {
    const [kategori] = await db.select().from(s.expenseCategories).where(eq(s.expenseCategories.name, "Bakım & onarım"));
    const gider = (ad: string) => ({ kategori: ad, tutar: 10, tarih: todayTR(), sube: "Tuzla" });
    const kasadan = (ad?: string) => ({ sube: "Tuzla", tur: "harcama", tutar: 10, belge: "yok", harcamalaraYaz: true, ...(ad ? { kategori: ad } : {}) });
    for (const [dil, ad] of [["tr", "Bakım & onarım"], ["en", "Maintenance & repairs"]] as const)
      for (const yazilan of ["Bakım & onarım", "Maintenance & repairs"])
        for (const [is, girdi] of [["harcama_ekle", gider(yazilan)], ["kasadan_cikan_ekle", kasadan(yazilan)]] as const) {
          const kart = await open(is, girdi, dil);
          assert.equal(((await satir(kart.id)).preview as { args: { categoryId: number } }).args.categoryId, kategori.id, `${dil} ${is}: ${yazilan}`);
          assert.ok(kart.lines.some((l) => lineText(l) === ad), `${dil} ${is}: ${JSON.stringify(kart.lines)}`);
          if (is === "harcama_ekle") assert.ok(kart.title.includes(ad) && kart.subject === ad, kart.title);
          if (dil === "en") for (const x of sozler(kart)) assert.doesNotMatch(x.replace(/Tuzla/g, ""), TURKCE);
          await confirm.cancelOp(me, kart.id);
        }
    // Kategorisiz kart ve iki kategoride geçen söz: seçenekler okuyanın dilinde, seçilen yanıt kategoriyi bulur
    for (const girdi of [kasadan(), kasadan("malzeme")]) {
      const [tr, en] = [await hata(open("kasadan_cikan_ekle", girdi)), await hata(open("kasadan_cikan_ekle", girdi, "en"))];
      assert.ok(tr instanceof QuestionError && en instanceof QuestionError);
      assert.equal(en.message, tr.message, "modelin okuduğu metin aynı");
      assert.equal(en.question.options.length, tr.question.options.length);
      for (const [i, e] of en.question.options.entries()) {
        assert.doesNotMatch(e.label, TURKCE);
        const secilen: unknown[] = [];
        for (const yanit of [e.value, tr.question.options[i].value])
          for (const dil of ["tr", "en"] as const) {
            const kart = await open("kasadan_cikan_ekle", kasadan(yanit), dil);
            secilen.push(((await satir(kart.id)).preview as { args: { categoryId: number } }).args.categoryId);
            await confirm.cancelOp(me, kart.id);
          }
        assert.equal(new Set(secilen).size, 1, e.label);
      }
    }
  });

  test("seçenek bir dilde sorulur, panelin dili değişince de aynı kaydı bulur", async () => {
    await db.insert(s.staff).values([
      { branchId: "tuzla", name: "Kim Fox", netSalary: 28_000, startMonth: "2026-01", sortOrder: 11 },
      { branchId: "marina", name: "Kim Fox", netSalary: 28_000, startMonth: "2026-02", sortOrder: 12 },
    ]);
    // Aynı şubede aynı adlı iki kişi: vardiyada o haftanın günleriyle, o da aynıysa sırasıyla ayrılır
    await db.insert(s.users).values([1, 2].map((n) => ({ email: `robin${n}@ornek.com`, name: "Robin Lane", passwordHash: "x", role: "staff" as const, branchId: "tuzla" })));
    // Son ikisinin şubesi ve günü de aynı: sırasıyla ayrılır
    await db.insert(s.reminders).values(["tuzla", null, null].map((branchId) => ({ title: "Water bill", kind: "fatura" as const, amount: 300, dueDate: todayTR(), anchorDate: todayTR(), repeat: "monthly" as const, branchId })));
    await db.insert(s.suppliers).values([
      { name: "Paper Co", key: "paper co 1", createdAt: new Date("2026-01-15T09:00:00Z") },
      { name: "Paper Co", key: "paper co 2", createdAt: new Date("2026-03-20T09:00:00Z") },
    ]);
    const sorular: [OpName, string, Record<string, unknown>, (ad: string) => unknown][] = [
      ["personel_ucret_degistir", "Kim Fox", { netMaas: 33_000, kapsam: "bu_aydan_itibaren" }, (kisi) => ({ kisi })],
      ["vardiya_hucre_yaz", "Robin Lane", { sube: "Tuzla", gunler: [{ gun: gun(3), metin: "10-18" }] }, (kisi) => ({ kisi })],
      ["vardiya_hafta_yaz", "Robin Lane", { sube: "Tuzla" }, (kisi) => ({ kisiler: [{ kisi, gunler: [{ gun: gun(3), metin: "10-18" }] }] })],
      ["hatirlatici_odendi", "Water bill", {}, (hatirlatici) => ({ hatirlatici })],
      ["tedarikci_odemesi_ekle", "Paper Co", { tutar: 10, tarih: todayTR(), odemeSekli: "havale", dagitim: "otomatik" }, (tedarikci) => ({ tedarikci })],
    ];
    for (const [is, ad, kalan, alan] of sorular) {
      const yanitla = async (yanit: string, dil: Dil) => {
        const kart = await open(is, { ...kalan, ...(alan(yanit) as object) }, dil, ALL_BRANCHES);
        const { args } = (await satir(kart.id)).preview as { args: unknown };
        assert.ok(args, is);
        await confirm.cancelOp(me, kart.id);
        return args;
      };
      const secenekler = async (dil: Dil) => {
        const e = await hata(open(is, { ...kalan, ...(alan(ad) as object) }, dil, ALL_BRANCHES));
        assert.ok(e instanceof QuestionError, `${is} ${dil}: ${String(e)}`);
        return e.question.options.map((o) => o.value);
      };
      const [tr, en] = [await secenekler("tr"), await secenekler("en")];
      assert.equal(tr.length, is === "hatirlatici_odendi" ? 3 : 2, is);
      assert.equal(en.length, tr.length, is);
      assert.notDeepEqual(en, tr, is);
      const secilen: unknown[] = [];
      for (const i of tr.keys()) {
        const beklenen = await yanitla(tr[i], "tr");
        secilen.push(beklenen);
        for (const [yanit, dil] of [[en[i], "en"], [tr[i], "en"], [en[i], "tr"]] as const) assert.deepEqual(await yanitla(yanit, dil), beklenen, `${is} ${dil}: ${yanit}`);
      }
      assert.equal(new Set(secilen.map((x) => JSON.stringify(x))).size, tr.length, `${is}: her seçenek ayrı kayıt`);
      // Hiçbir dilin seçeneği olmayan ayırt edici kayıt seçmez
      const yok = await hata(open(is, { ...kalan, ...(alan(`${ad} · Kadıköy`) as object) }, "en", ALL_BRANCHES));
      assert.ok(yok instanceof ToolInputError && !(yok instanceof QuestionError), is);
    }
  });
});

test("kişiye giden ret: Türkçede metnin kendisi; İngilizcede katalog metni, soru ya da genel söz; modelin metni gösterilmez", () => {
  const genel = "The card couldn’t be opened.";
  assert.equal(kisiyeRet(new Error("bağlantı"), "en", genel), null);
  assert.equal(kisiyeRet(new ToolInputError("Kaynak ve hedef aynı hafta."), "tr", genel), "Kaynak ve hedef aynı hafta.");
  assert.equal(kisiyeRet(new ToolInputError("Kaynak ve hedef aynı hafta."), "en", genel), genel);
  assert.equal(kisiyeRet(new KartReddi("Not on the menu."), "en", genel), "Not on the menu.");
  assert.equal(kisiyeRet(new QuestionError("Kullanıcıya sor.", { field: "boy", text: "Which size?", options: [] }), "en", genel), "Which size?");
});
