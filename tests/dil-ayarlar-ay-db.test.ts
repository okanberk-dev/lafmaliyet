// Ayarlar'ın aya bağlı eylemleri ve iki sunucu kartı gerçek Postgres'te (docs/DIL.md): dönem kapanışı, ön kontrol, bekleyen
// kaydın kararı ve açılış öncesi kayıtların toplu ataması. Yazılan satır, saklanan kapanış ve işlem geçmişi eylemi yapanın
// diline bağlı değil; Türkçe iletiler ve çizim ekran çevrilmeden önceki gibi (tests/fixtures/para-altin/dil-ayarlar-ay).
//
// DIL_AYARLAR_AY_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/dil-ayarlar-ay-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { createElement, type ReactNode } from "react";

import { ALL_BRANCHES } from "../src/lib/branches";
import type { Dil } from "../src/lib/dil";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import * as s from "../src/server/db/schema";

import { GOODS_CATEGORIES } from "./helpers/fatura-kategorileri";
import { okunanSozler } from "./helpers/kafe-sozu";
import { dildeCiz, sade, turkceIz } from "./helpers/kullanici-cizimleri";
import { altin } from "./helpers/para-altin";
import { girisYap, KENYA, kur, type Ortam } from "./helpers/para-altin-db";
import { ciz, coz, istemciKancalari } from "./helpers/sunucu-cizimi";

const URL_ = process.env.DIL_AYARLAR_AY_TEST_DATABASE_URL;
/** Şubelerin adı uydurma: İngilizce ekranda kalan Türkçe söz aranırken karışmasın */
const ADLAR = { tuzla: "North", marina: "South", nairobi: "Nairobi" };

describe("Ayarlar'ın aya bağlı eylemleri okuyanın dilinde", { skip: !URL_ && "DIL_AYARLAR_AY_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  let tutucuyla: typeof import("../src/server/auth/istek-tutucusu").tutucuyla;
  let kisi = 0;

  before(async () => {
    istemciKancalari("/panel/ayarlar");
    ({ tutucuyla } = await import("../src/server/auth/istek-tutucusu"));
    o = await kur(URL_!, `lm_dil_ayarlar_ay_${process.pid}`, "verili");
    process.env.LADMIN_ANA_ADMIN = "asil@ornek.com";
    [{ id: kisi }] = await o.db.insert(s.users).values({ email: "alex@ornek.com", name: "Alex Full", role: "admin", passwordHash: "x" }).returning({ id: s.users.id });
    for (const [id, name] of Object.entries(ADLAR)) await o.db.update(s.branches).set({ name }).where(eq(s.branches.id, id));
  });
  after(async () => {
    await o?.kapat();
  });

  /** Senaryonun kayıtları: her koşu aynı yerden, aynı kimliklerle başlar */
  async function hazirla() {
    await o.db.execute(sql`TRUNCATE months, pnl_entries, invoices, expense_entries, expense_categories, fixed_expenses, investments, reminders, activity_log RESTART IDENTITY CASCADE`);
    await o.db.execute(sql`DELETE FROM integration_state WHERE key = 'donem.kapali' OR key LIKE 'sube.toplu-atama:%'`);
    await o.db.update(s.branches).set({ openedOn: null });
    const at = new Date("2026-10-20T09:00:00Z");
    const [repairs, panel] = await o.db.insert(s.expenseCategories).values([{ name: "Repairs", section: "genel" }, { name: "Nakit malzeme alımı", section: "genel" }]).returning();
    await o.db.insert(s.expenseEntries).values([
      { date: "2026-10-05", categoryId: repairs.id, amount: 1250.5, description: "Water pump", branchId: null, createdBy: "Alex Full", createdAt: at },
      { date: "2026-10-06", categoryId: panel.id, amount: 80, description: "Gelir-gider tablosundan aktarıldı", branchId: null, createdBy: "Alex Full", createdAt: at },
      { date: "2026-09-06", categoryId: repairs.id, amount: 40, description: null, branchId: null, createdBy: "Alex Full", createdAt: at },
    ]);
    await o.db.insert(s.invoices).values({ supplier: "Example Foods", date: "2026-10-07", category: GOODS_CATEGORIES[0], amount: 11000, payable: 12000, source: "manual", createdAt: at });
    await o.db.insert(s.fixedExpenses).values([
      { name: "Alarm", section: "genel", period: "aylik", amount: 12000, startMonth: "2026-07", branchId: null },
      { name: "Insurance", section: "genel", period: "yillik", amount: 1250, startMonth: null, branchId: null },
      { name: "Cleaning crew", section: "genel", period: "haftalik", amount: 900, startMonth: "2026-11", branchId: null },
    ]);
    await o.db.insert(s.investments).values([{ name: "Oven", amount: 15300, date: null }, { name: "Sign", amount: 400, date: "spring 2026" }, { name: "Tables", amount: 94868, date: "2026-07-14" }, { name: "Chairs", amount: 100, date: "2026-07" }]);
    await o.db.insert(s.reminders).values([
      { title: "Rent payment", dueDate: "2026-10-25", anchorDate: "2026-10-25", repeat: "monthly", amount: 60000, createdAt: at },
      { title: "Fee", dueDate: "2026-10-26", anchorDate: "2026-10-26", repeat: "none", createdAt: at },
    ]);
    return { repairs: repairs.id };
  }

  /** Yanıttaki toplu kimlik her koşuda başkadır */
  const KISA_NO = /(?<![0-9a-f])[0-9a-f]{8}(?![0-9a-f])/g;
  const kimliksiz = <T>(v: T): T => JSON.parse(JSON.stringify(v ?? null).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<kimlik>").replace(KISA_NO, "<kısa>")) as T;
  const kart = async (yol: "period-card" | "backfill-card", dil: Dil) => {
    const mod = (await import(`../src/app/panel/ayarlar/${yol}`)) as Record<string, unknown>;
    const cizilen = await tutucuyla(() => coz(createElement(mod[yol === "period-card" ? "ClosedPeriodCard" : "BackfillCard"] as never, { dil } as never)));
    return dil === "en" ? dildeCiz(dil, cizilen as ReactNode, { yol: "/panel/ayarlar" }) : kimliksiz(sade(await ciz(cizilen)));
  };

  /** Yöneticinin bu bölümlerden yapabildiği her iş ve her ret; kartlar arada çizilir */
  async function senaryo(dil: Dil) {
    const { closePeriod, reopenPeriod, decideHeldRecord } = await import("../src/server/actions/closed-period");
    const { periodPrecheck } = await import("../src/server/actions/period-precheck");
    const { applyBranchBackfill, previewBranchBackfill, undoBranchBackfill } = await import("../src/server/actions/branch-backfill");
    const { CLOSED_PERIODS_KEY } = await import("../src/lib/closed-period");
    const { repairs } = await hazirla();
    await o.db.update(s.users).set({ locale: dil === "en" ? "en" : null }).where(eq(s.users.id, kisi));
    await girisYap(o, kisi, ALL_BRANCHES);
    const yanitlar: [string, unknown][] = [];
    const cizimler: Record<string, string> = {};
    const yap = async <T>(ad: string, fn: () => Promise<T>) => {
      const r = await tutucuyla(fn);
      yanitlar.push([ad, kimliksiz(r)]);
      return r;
    };
    const cizim = async (ad: string, yol: Parameters<typeof kart>[0]) => void (cizimler[ad] = await kart(yol, dil));

    // Dönem kapanışı
    await cizim("dönem, kapalı ay yok", "period-card");
    await yap("ön kontrol", () => periodPrecheck("2026-10"));
    await yap("ret: ön kontrol, ay geçersiz", () => periodPrecheck("x"));
    await yap("ret: ay bitmedi", () => closePeriod("2026-11"));
    await yap("ret: ay geçersiz", () => closePeriod("2026-13"));
    await yap("kapat", () => closePeriod("2026-10"));
    await yap("ret: zaten kapalı", () => closePeriod("2026-10"));
    const saklanan = (await o.db.select().from(s.integrationState).where(eq(s.integrationState.key, CLOSED_PERIODS_KEY)))[0].value;
    // Kapanıştan sonra gelen iki kayıt ve kapanıştan önce açılmış bir faturanın değişen tutarı
    const sonra = new Date("2026-11-25T12:00:00Z");
    const [f] = await o.db.insert(s.invoices).values({ supplier: "Late Supplier", invoiceNo: "X-1", date: "2026-10-09", category: GOODS_CATEGORIES[0], amount: 450, payable: 500, source: "parasut", createdAt: sonra }).returning({ id: s.invoices.id });
    const [h] = await o.db.insert(s.expenseEntries).values({ date: "2026-10-11", categoryId: repairs, amount: 75.25, description: "Lock", branchId: null, createdBy: "Alex Full", createdAt: sonra }).returning({ id: s.expenseEntries.id });
    await o.db.update(s.invoices).set({ payable: 13000 }).where(eq(s.invoices.supplier, "Example Foods"));
    await cizim("dönem, bekleyen kayıtlar", "period-card");
    await yap("bu aya al", () => decideHeldRecord({ kind: "expense", id: h.id, decision: "move" }));
    await yap("kapalı aya işle", () => decideHeldRecord({ kind: "invoice", id: f.id, decision: "accept" }));
    await yap("ret: artık beklemiyor", () => decideHeldRecord({ kind: "invoice", id: f.id, decision: "accept" }));
    await yap("ret: kayıt yok", () => decideHeldRecord({ kind: "expense", id: 99999, decision: "move" }));

    // Açılış öncesi kayıtlar (Ekim kapalı: o ayın harcaması atlanır)
    await cizim("açılış öncesi, açılış günü yok", "backfill-card");
    await o.db.update(s.branches).set({ openedOn: "2026-11-13" }).where(eq(s.branches.id, "marina"));
    await yap("önizleme", () => previewBranchBackfill());
    await cizim("açılış öncesi, kayıtlar", "backfill-card");
    const sec = [{ kind: "sabit", id: 1 }, { kind: "sabit", id: 2 }, { kind: "yatirim", id: 3 }, { kind: "harcama", id: 1 }, { kind: "harcama", id: 3 }, { kind: "hatirlatici", id: 777 }] as const;
    await yap("ret: seçim yok", () => applyBranchBackfill({ target: "tuzla", picks: [] }));
    await yap("ret: şube yok", () => applyBranchBackfill({ target: "", picks: [...sec] }));
    await yap("ret: çok kayıt", () => applyBranchBackfill({ target: "tuzla", picks: Array.from({ length: 2001 }, (_, i) => ({ kind: "sabit" as const, id: i + 1 })) }));
    await yap("ret: olmayan şube", () => applyBranchBackfill({ target: "elsewhere", picks: [...sec] }));
    await yap("ret: yabancı para birimli şube", () => applyBranchBackfill({ target: KENYA.id, picks: [...sec] }));
    const atama = await yap("ata", () => applyBranchBackfill({ target: "tuzla", picks: [...sec] }));
    assert.ok(atama.ok);
    await cizim("açılış öncesi, atamadan sonra", "backfill-card");
    await o.db.update(s.fixedExpenses).set({ branchId: "marina" }).where(eq(s.fixedExpenses.id, 2));
    await yap("geri al", () => undoBranchBackfill(atama.data.batchId));
    await yap("ret: zaten geri alındı", () => undoBranchBackfill(atama.data.batchId));
    await yap("ret: atama yok", () => undoBranchBackfill("0".repeat(8)));

    // Yeniden açma
    await yap("ret: kısa gerekçe", () => reopenPeriod("2026-10", " x "));
    await yap("ret: uzun gerekçe", () => reopenPeriod("2026-10", "x".repeat(301)));
    await yap("yeniden aç", () => reopenPeriod("2026-10", "The accountant will correct it"));
    await yap("ret: zaten açık", () => reopenPeriod("2026-10", "The accountant will correct it"));

    const yazilan = kimliksiz({
      saklanan,
      gecmis: (await o.db.select().from(s.activityLog).orderBy(s.activityLog.id)).map((x) => ({ action: x.action, detail: x.detail, branchId: x.branchId })),
      toplu: (await o.db.select().from(s.integrationState).where(sql`key LIKE 'sube.toplu-atama:%'`)).map((x) => x.value),
      faturalar: await o.db.select({ id: s.invoices.id, gun: s.invoices.periodDate }).from(s.invoices).orderBy(s.invoices.id),
      harcamalar: await o.db.select({ id: s.expenseEntries.id, gun: s.expenseEntries.periodDate, sube: s.expenseEntries.branchId }).from(s.expenseEntries).orderBy(s.expenseEntries.id),
      sabitler: await o.db.select({ id: s.fixedExpenses.id, sube: s.fixedExpenses.branchId }).from(s.fixedExpenses).orderBy(s.fixedExpenses.id),
    });
    return { yanitlar, cizimler, yazilan };
  }

  test("Türkçe iletiler, kartlar, yazılan satırlar ve işlem geçmişi çeviriden önceki gibi", async () => {
    const r = await senaryo("tr");
    altin("dil-ayarlar-ay/eylemler", { yanitlar: r.yanitlar, yazilan: r.yazilan });
    altin("dil-ayarlar-ay/kartlar", Object.fromEntries(Object.entries(r.cizimler).map(([ad, html]) => [ad, turkceIz(html)])));
  });

  test("İngilizce gören yönetici aynı işi yapar: aynı satırlar ve Türkçe işlem geçmişi; iletide ve kartta Türkçe söz kalmaz", async () => {
    const tr = await senaryo("tr");
    const en = await senaryo("en");
    assert.deepEqual(en.yazilan, tr.yazilan);
    assert.ok(en.yazilan.gecmis.some((x) => x.action === "Dönem yeniden açıldı" && /^Ekim 2026 · gerekçe: The accountant will correct it$/.test(x.detail ?? "")), "gerekçe yazıldığı gibi, satır Türkçe");
    const sonuc = (r: unknown) => (r as { ok: boolean }).ok;
    assert.deepEqual(en.yanitlar.map(([ad, r]) => [ad, sonuc(r)]), tr.yanitlar.map(([ad, r]) => [ad, sonuc(r)]));
    assert.deepEqual(tr.yanitlar.filter(([ad, r]) => ad.startsWith("ret: ") === sonuc(r)).map(([ad]) => ad), [], "her ret reddedilir, öbürleri geçer");

    const sozler = (v: unknown, k = ""): string[] => (typeof v === "string" ? (["key", "kind", "id", "subeId", "href", "target", "batchId", "shortId"].includes(k) ? [] : [v]) : v && typeof v === "object" ? Object.entries(v).flatMap(([a, x]) => sozler(x, Array.isArray(v) ? k : a)) : []);
    const kalan = en.yanitlar.flatMap(([ad, r]) => sozler(r).flatMap((soz) => turkceKalanlar(soz, TURKCE_ASCII).map((t) => `${ad}: "${t}" … ${soz}`)));
    for (const [ad, html] of Object.entries(en.cizimler)) {
      // Atamanın kısa numarası rastgeledir: "4de71203" içindeki "de" Türkçe söz değildir
      const soz = okunanSozler(html).replace(KISA_NO, "");
      kalan.push(...turkceKalanlar(soz, TURKCE_ASCII).map((t) => `${ad}: "${t}" … ${soz.slice(Math.max(0, soz.indexOf(t) - 60), soz.indexOf(t) + 60)}`));
    }
    assert.deepEqual([...new Set(kalan)], []);
    for (const ad of ["Late Supplier", "X-1", "Lock", "Alex Full"]) assert.ok(en.cizimler["dönem, bekleyen kayıtlar"].includes(ad), ad);
  });
});
