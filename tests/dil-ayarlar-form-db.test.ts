// Ayarlar formunun, Personel bordrosu ve Şirket tipi kartlarının eylemleri gerçek Postgres'te (docs/DIL.md): İngilizce gören
// yönetici kaydedince de yazılan satırlar ve işlem geçmişi Türkçe ve aynıdır; dönen değişiklik ve ret onun dilindedir.
//
// DIL_AYARLAR_FORM_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/dil-ayarlar-form-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { eq, like, sql } from "drizzle-orm";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PathnameContext, SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { createElement, type ReactNode } from "react";
import { prerenderToNodeStream } from "react-dom/static";

import { DilSaglayici } from "../src/components/dil/dil-saglayici";

import { ALL_BRANCHES } from "../src/lib/branches";
import type { Dil } from "../src/lib/dil";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import * as s from "../src/server/db/schema";

import { okunanSozler } from "./helpers/kafe-sozu";
import { girisYap, kur, type Ortam } from "./helpers/para-altin-db";
import { coz, istemciKancalari } from "./helpers/sunucu-cizimi";

const URL_ = process.env.DIL_AYARLAR_FORM_TEST_DATABASE_URL;

describe("Ayarlar'ın eylemleri okuyanın dilinde, kaydı Türkçe", { skip: !URL_ && "DIL_AYARLAR_FORM_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  let tutucuyla: typeof import("../src/server/auth/istek-tutucusu").tutucuyla;
  let kisi = 0;

  before(async () => {
    istemciKancalari("/panel/ayarlar");
    ({ tutucuyla } = await import("../src/server/auth/istek-tutucusu"));
    o = await kur(URL_!, `lm_dil_ayarlar_form_${process.pid}`, "yok");
    process.env.LADMIN_ANA_ADMIN = "asil@ornek.com";
    [{ id: kisi }] = await o.db.insert(s.users).values({ email: "alex@ornek.com", name: "Alex Full", role: "admin", passwordHash: "x" }).returning({ id: s.users.id });
    await o.db.update(s.branches).set({ name: "North" }).where(eq(s.branches.id, "marina"));
  });
  after(async () => {
    await o?.kapat();
  });

  /** Her koşu aynı ayarlarla başlar */
  async function hazirla() {
    await o.db.execute(sql`TRUNCATE setting_versions, activity_log RESTART IDENTITY`);
    await o.db.delete(s.settings);
    await o.db.delete(s.integrationState).where(sql`key in ('donem.kapali', 'tax.settings')`);
    await o.db.insert(s.integrationState).values({ key: "donem.kapali", value: { months: { "2026-09": { at: "2026-10-05T09:00:00.000Z", by: "Alex Full" } } } });
    await o.db.insert(s.settings).values([{ key: "kdv", value: 0.1 }, { key: "hedefMaliyet", value: 0.3 }, { key: "shotTek", value: 11 }, { key: "publicMenu", value: false }, { key: "stokFifoBaslangic", value: "2026-10" }]);
  }

  async function senaryo(dil: Dil) {
    const a = await import("../src/server/actions/settings");
    const { savePayrollSettings } = await import("../src/server/actions/payroll-settings");
    const { saveCompanyType } = await import("../src/server/actions/sirket-tipi");
    const { monthChangeRows } = await import("../src/server/month-settings-view");
    const { applySettingChange } = await import("../src/server/setting-versions");
    await hazirla();
    await o.db.update(s.users).set({ locale: dil === "en" ? "en" : null }).where(eq(s.users.id, kisi));
    await girisYap(o, kisi, ALL_BRANCHES);
    const yanitlar: Record<string, unknown> = {};
    /** Dönen sözler: değişiklik satırları ya da ret */
    const yap = async <T>(ad: string, fn: () => Promise<T>) => {
      const r = await tutucuyla(fn);
      const y = r as { ok: boolean; error?: string; data?: { changes?: string[]; change?: string | null; text?: string } };
      yanitlar[ad] = y.ok ? (y.data!.changes ?? y.data!.text ?? y.data!.change) : y.error;
      assert.equal(y.ok, !ad.startsWith("ret: "), `${ad}: ${y.error}`);
      return r;
    };
    const KASIM = { mode: "from", month: "2026-11" } as const;
    const ilk = await yap("oranlar ve ölçüler", () => a.saveSettings({ kdv: 0.2, hedefMaliyet: 0.275, shotTek: 1250.5, publicMenu: true }, KASIM));
    await yap("aynı değer", () => a.saveSettings({ kdv: 0.2, publicMenu: true }, KASIM));
    await yap("yalnız bir ay", () => a.saveSettings({ fire: 0.0725 }, { mode: "only", month: "2026-12" }));
    await yap("ret: binde bir", () => a.saveSettings({ hedefMaliyet: 0.001 }, KASIM));
    await yap("ret: hedef sıfır", () => a.saveSettings({ hedefMaliyet: 0 }, KASIM));
    await yap("ret: pot sıfır", () => a.saveSettings({ potMl: 0 }, KASIM));
    await yap("ret: kapalı ay", () => a.saveSettings({ kdv: 0.18 }, { mode: "from", month: "2026-09" }));
    await yap("geri al", () => a.restoreSettingChanges((ilk as { data: { undo: Parameters<typeof a.restoreSettingChanges>[0] } }).data.undo));
    await yap("ret: geri alma eskidi", () => a.restoreSettingChanges((ilk as { data: { undo: Parameters<typeof a.restoreSettingChanges>[0] } }).data.undo));
    await yap("ret: geri alma, bilinmeyen ayar", () => a.restoreSettingChanges([{ key: "x", branchId: "", before: [], after: [], affected: { from: "2026-11", through: null } } as never]));

    await yap("sürüm", () => a.saveCalcRuleVersion(2, "2026-11"));
    await yap("sürüm, aynı", () => a.saveCalcRuleVersion(2, "2026-11"));
    await yap("ret: sürüm tam sayı", () => a.saveCalcRuleVersion(1.5, "2026-11"));
    await yap("ret: sürüm geri", () => a.saveCalcRuleVersion(1, "2026-12"));
    await yap("stok, kapat", () => a.saveStockValuationStart(null));
    await yap("stok, aç", () => a.saveStockValuationStart("2026-08"));
    await yap("ret: stok ayı", () => a.saveStockValuationStart("2026-13"));

    // Şubenin POS oranı: satırda şubenin adı yazıldığı gibi
    await o.db.transaction((tx) => applySettingChange(tx, { key: "posRate", branchId: "marina", value: 0.03, month: "2026-11", mode: "from", by: "Alex Full" }));
    const surumler = await o.db.select().from(s.settingVersions).orderBy(s.settingVersions.id);
    const satirlar = monthChangeRows(surumler.map((v) => ({ ...v, createdAt: undefined })) as never, { kdv: 0.1, fire: 0.05, hesapSurumu: 1 }, new Map([["marina", "North"]]), ["2026-09"], dil).map(({ label, fromText, valueText, backText }) => [label, fromText, valueText, backText]);
    const idOf = (key: string, ay: string) => surumler.find((v) => v.key === key && v.fromMonth === ay)!.id;
    await yap("kaldır", () => a.removeSettingChange(idOf("fire", "2026-12")));
    await yap("kaldır, şubenin oranı", () => a.removeSettingChange(idOf("posRate", "2026-11")));
    await yap("ret: kaldırma, yok", () => a.removeSettingChange(99_999));
    await yap("ret: kaldırma, başlangıç", () => a.removeSettingChange(idOf("fire", "2000-01")));
    const [eski] = await o.db.insert(s.settingVersions).values({ key: "kdvHizmet", branchId: "", fromMonth: "2026-08", value: 0.18 }).returning({ id: s.settingVersions.id });
    await yap("ret: kaldırma, kapalı ay", () => a.removeSettingChange(eski.id));

    await yap("bordro", () => savePayrollSettings({ periodStart: "2026-07-01", minWageSupport: true, sgkEmployer: 0.2 }));
    await yap("ret: bordro oranı", () => savePayrollSettings({ periodStart: "2026-07-01", minWageSupport: true, sgkEmployer: 0.3 }));
    await yap("ret: bordro dönemi", () => savePayrollSettings({ periodStart: "x", minWageSupport: true, sgkEmployer: 0.2 }));
    await yap("şirket", () => saveCompanyType({ companyType: "limited", firstActivity: "ilk", foundedYear: 2026 }));
    await yap("ret: şirket yılı", () => saveCompanyType({ companyType: "limited", firstActivity: "ilk", foundedYear: 2030 }));

    const yazilan = {
      gecmis: (await o.db.select().from(s.activityLog).orderBy(s.activityLog.id)).map((x) => [x.action, x.detail, x.branchId]),
      ayarlar: (await o.db.select({ key: s.settings.key, value: s.settings.value }).from(s.settings)).sort((x, y) => x.key.localeCompare(y.key)),
      surumler: (await o.db.select().from(s.settingVersions).orderBy(s.settingVersions.id)).map(({ createdAt: _c, ...v }) => v),
      bordro: (await o.db.select().from(s.integrationState).where(like(s.integrationState.key, "tax.settings"))).map((x) => x.value),
    };
    return { yanitlar, satirlar, yazilan };
  }

  /** İşlem geçmişinin satırları, eylemler çevrilmeden önceki cümlelerle */
  const GECMIS = [
    "Satış KDV %10 → %20 (Kasım 2026'dan itibaren), Hedef maliyet oranı: %30 → %27,5, Tek shot (gr): 11 → 1.250,5, QR menü yayında: hayır → evet",
    "Fire payı %5 → %7,25 (Aralık 2026)",
    "Geri alındı: Satış KDV %20 → %10 (Kasım 2026'dan itibaren)",
    "Hesap kuralı sürümü sürüm 1 → sürüm 2 (Kasım 2026'dan itibaren)",
    "Stok değerleme: FIFO, başlangıç Ekim 2026 → ay sonu fiyatı (FIFO kapalı)",
    "Stok değerleme: ay sonu fiyatı (FIFO kapalı) → FIFO, başlangıç Ağustos 2026",
    "Fire payı: Aralık 2026 değişikliği (%7,25) kaldırıldı, %5 geçerli",
    "North POS oranı: Kasım 2026 değişikliği (%3) kaldırıldı, %2 geçerli",
    "Hesap döneminin başı: 25.06.2026 → 01.07.2026, Asgari ücret desteği: hayır → evet, SGK işveren payı (bordro): kural tablosundan → %20",
    "Şirket tipi: Seçilmedi → Limited şirket, Şirket ilk kez kuruldu: yanıtsız → evet, Kuruluş yılı: yok → 2026",
  ];

  test("Türkçe gören yönetici: işlem geçmişi ve dönen söz çeviriden önceki gibi, ikisi aynı", async () => {
    const r = await senaryo("tr");
    assert.deepEqual(r.yazilan.gecmis, GECMIS.map((x) => ["Ayarlar", x, null]));
    // Kayda giden her değişiklik ekrana da aynı sözle döner
    const donen = Object.entries(r.yanitlar).filter(([ad, y]) => !ad.startsWith("ret: ") && y && (y as string[]).length).map(([, y]) => (Array.isArray(y) ? y.join(", ") : y));
    assert.deepEqual(donen, GECMIS);
    assert.deepEqual(
      Object.fromEntries(Object.entries(r.yanitlar).filter(([ad]) => ad.startsWith("ret: "))),
      {
        "ret: binde bir": "Hedef maliyet oranı %0,1 olamaz; yüzde olarak yazın (ör. %10 için 10)",
        "ret: hedef sıfır": "Hedef maliyet oranı 0'dan büyük olmalı",
        "ret: pot sıfır": "Pottan çıkan miktar 0'dan büyük olmalı",
        "ret: kapalı ay": "Eylül 2026 kapalı: bu değişiklik kapalı ayın rakamını değiştirirdi. Kapalı aydan sonraki bir ay seçin ya da önce dönemi açın (Ayarlar › Dönem kapanışı).",
        "ret: geri alma eskidi": "Satış KDV bu arada yeniden değişti; geri alınamadı. Değeri Ayarlar'dan yeniden girin.",
        "ret: geri alma, bilinmeyen ayar": "Geçersiz ayar",
        "ret: sürüm tam sayı": "Sürüm tam sayı olmalı",
        "ret: sürüm geri": "Hesap kuralı sürümü geriye dönmez: Kasım 2026 ayında sürüm 2 geçerli, daha küçük değer girilemez",
        "ret: stok ayı": "Geçerli bir ay seçin",
        "ret: kaldırma, yok": "Değişiklik bulunamadı (sayfayı yenileyin)",
        "ret: kaldırma, başlangıç": "Başlangıç değeri kaldırılamaz; değiştirmek için yeni bir değer girin.",
        "ret: kaldırma, kapalı ay": "Eylül 2026 kapalı: kaldırmak kapalı ayın rakamını değiştirirdi. Önce dönemi açın (Ayarlar › Dönem kapanışı).",
        "ret: bordro oranı": "SGK işveren payı en çok %21,75 olabilir (indirimsiz yasal oran)",
        "ret: bordro dönemi": "Hesap döneminin başı geçerli bir gün olmalı",
        "ret: şirket yılı": "Kuruluş yılı 2026'den sonra olamaz",
      },
    );
    assert.deepEqual(r.satirlar[3], ["POS oranı · North", "Kasım 2026'dan itibaren", "%3", "%2"]);
  });

  test("İngilizce gören yönetici: aynı satırlar, Türkçe işlem geçmişi, İngilizce yanıt", async () => {
    const tr = await senaryo("tr");
    const en = await senaryo("en");
    assert.deepEqual(en.yazilan, tr.yazilan);
    const kalan = Object.entries({ ...en.yanitlar, satirlar: en.satirlar }).flatMap(([ad, y]) => turkceKalanlar(JSON.stringify(y ?? ""), TURKCE_ASCII).map((t) => `${ad}: "${t}" … ${JSON.stringify(y)}`));
    assert.deepEqual(kalan, []);
    const y = en.yanitlar;
    assert.deepEqual(y["oranlar ve ölçüler"], ["VAT on sales 10% → 20% (from November 2026)", "Target cost ratio: 30% → 27.5%", "Single shot (g): 11 → 1,250.5", "QR menu published: no → yes"]);
    assert.deepEqual(y["geri al"], ["Undone: VAT on sales 20% → 10% (from November 2026)"]);
    assert.equal(y["stok, aç"], "Stock valuation: month-end price (FIFO off) → FIFO, starting August 2026");
    assert.equal(y["kaldır, şubenin oranı"], "North · Card terminal rate: the change of November 2026 (3%) was removed; it is 2% again");
    assert.equal(y["ret: binde bir"], "Target cost ratio can’t be 0.1%; enter it as a percentage (e.g. 10 for 10%)");
    assert.equal(y["ret: kaldırma, kapalı ay"], "September 2026 is closed: removing this would alter the figures of a closed month. Reopen the period first (Settings › Period closing).");
    assert.deepEqual(y.bordro, ["Start of the accounting period: 25.06.2026 → 01.07.2026", "Minimum wage support: no → yes", "Employer social security (payroll): from the rule table → 20%"]);
    assert.deepEqual(y.şirket, ["Company type: Not chosen → Limited company", "Newly founded company: no answer → yes", "Year founded: none → 2026"]);
    assert.deepEqual(en.satirlar[3], ["Card terminal rate · North", "from November 2026", "3%", "2%"]);
  });

  /** Sayfanın tamamı, bütün kartlarıyla; çevresi Türkçe (dili sayfanın kendisi verir). Çizilemeyen parça hatadır */
  async function sayfa(dil: Dil, secim: string): Promise<string> {
    const yol = { push() {}, replace() {}, refresh() {}, prefetch() {}, back() {}, forward() {} };
    const gezinme = createRequire(import.meta.url)("next/navigation") as Record<string, unknown>;
    gezinme.useRouter ??= () => yol;
    gezinme.useSearchParams ??= () => new URLSearchParams();
    await o.db.update(s.users).set({ locale: dil === "en" ? "en" : null }).where(eq(s.users.id, kisi));
    await girisYap(o, kisi, secim);
    const { default: Sayfa } = (await import("../src/app/panel/ayarlar/page")) as { default: () => unknown };
    const agac = (await tutucuyla(() => coz(Sayfa()))) as ReactNode;
    const hatalar: unknown[] = [];
    const { prelude } = await prerenderToNodeStream(
      createElement(AppRouterContext.Provider, { value: yol as never }, createElement(PathnameContext.Provider, { value: "/panel/ayarlar" }, createElement(SearchParamsContext.Provider, { value: new URLSearchParams() }, createElement(DilSaglayici, { dil: "tr" } as never, agac)))),
      { onError: (e: unknown) => void hatalar.push(e) },
    );
    const parcalar: Buffer[] = [];
    for await (const p of prelude) parcalar.push(Buffer.from(p as Uint8Array));
    assert.deepEqual(hatalar, []);
    return Buffer.concat(parcalar).toString("utf8").replaceAll("&amp;", "&").replaceAll("&#x27;", "'");
  }

  test("sayfanın tamamı İngilizce: kalan Türkçe sözler yalnız kayıtlı adlar; bağlantılar ve bölümler Türkçedekiyle aynı", async () => {
    await hazirla();
    // Kişilerin yazdığı adlar (kategori, sayım grubu, ürün kategorisi, tedarikçi, kişi): iki dilde yazıldığı gibi
    const adlar = (await o.db.execute(sql`select name from categories union all select name from invoice_categories union all select name from ingredient_categories union all select name from count_groups union all select name from expense_categories union all select supplier from invoices union all select name from users`)) as unknown as { rows?: { name: string }[] };
    const veri = ((adlar.rows ?? adlar) as { name: string }[]).map((x) => x.name).join(" ");
    for (const secim of [ALL_BRANCHES, "marina"]) {
      const [tr, en] = [await sayfa("tr", secim), await sayfa("en", secim)];
      const bolumler = (html: string) => [...html.matchAll(/<(?:section|a|div)[^>]* (?:id|href)="([^"]+)"/g)].map((m) => m[1]);
      assert.ok(bolumler(tr).length > 60, `${bolumler(tr).length} bağlantı ve bölüm`);
      assert.deepEqual(bolumler(en), bolumler(tr), secim);
      const soz = okunanSozler(en.replace(/<(\w+)(?: [^>]*)? lang="tr"[^>]*>[^<]*<\/\1>/g, "").replaceAll("docs/ASISTAN-SES.md", ""));
      const kalan = [...new Set(turkceKalanlar(soz, TURKCE_ASCII))].filter((t) => !veri.includes(t));
      assert.deepEqual(kalan.map((t) => `"${t}": ${soz.slice(Math.max(0, soz.indexOf(t) - 60), soz.indexOf(t) + 60)}`), [], secim);
    }
  });
});
