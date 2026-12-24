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
import { ALL_BRANCHES, DEFAULT_BRANCHES } from "../src/lib/branches";
import type { Dil } from "../src/lib/dil";
import { ToolInputError } from "../src/lib/mcp/answers/common";
import { addDays, todayTR } from "../src/lib/reminders";
import { weekStart } from "../src/lib/vardiya";
import * as s from "../src/server/db/schema";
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
  const me = { id: 0, name: "Robin Admin", role: "admin" as const };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "dil-kart-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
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
    confirm = await import("../src/server/assistant-ops/confirm");

    const [milk] = await db.insert(s.ingredients).values({ name: "Whole Milk", category: "Süt", packageDesc: "1 L", packagePrice: 1040.5, packageSize: 1000, unit: "ml", countUnit: "LT", countGroup: "SÜT", priceSource: "manual", sortOrder: 1 }).returning();
    await db.insert(s.ingredients).values({ name: "Cocoa", category: "Kuru", packageDesc: "1 kg", packagePrice: 400, packageSize: 1000, unit: "gr", sortOrder: 2 });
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
    await db.insert(s.staff).values({ branchId: "tuzla", name: "Dana Kay", netSalary: 28_000, startMonth: "2026-01", sortOrder: 1 });
  });

  after(async () => {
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
});

test("kişiye giden ret: Türkçede metnin kendisi; İngilizcede katalog metni, soru ya da genel söz; modelin metni gösterilmez", () => {
  const genel = "The card couldn’t be opened.";
  assert.equal(kisiyeRet(new Error("bağlantı"), "en", genel), null);
  assert.equal(kisiyeRet(new ToolInputError("Kaynak ve hedef aynı hafta."), "tr", genel), "Kaynak ve hedef aynı hafta.");
  assert.equal(kisiyeRet(new ToolInputError("Kaynak ve hedef aynı hafta."), "en", genel), genel);
  assert.equal(kisiyeRet(new KartReddi("Not on the menu."), "en", genel), "Not on the menu.");
  assert.equal(kisiyeRet(new QuestionError("Kullanıcıya sor.", { field: "boy", text: "Which size?", options: [] }), "en", genel), "Which size?");
});
