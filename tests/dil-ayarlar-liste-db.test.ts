// Ayarlar'ın listelerinin, asistan kartının ve "Bağlantıları sına"nın eylemleri gerçek Postgres'te (docs/DIL.md): ret ve
// sonuç kaydedenin dilinde; listeye yazılan satır, saklanan ayar ve işlem geçmişi kim kaydederse kaydetsin aynı ve Türkçe.
// Türkçesi ekranlar çevrilmeden önceki gibi (tests/fixtures/para-altin/dil-ayarlar-liste/eylemler.json).
//
// DIL_AYARLAR_LISTE_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/dil-ayarlar-liste-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { eq, notInArray, sql } from "drizzle-orm";

import { ALL_BRANCHES } from "../src/lib/branches";
import type { Dil } from "../src/lib/dil";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { PACKAGING_CATEGORY, PACKAGING_COUNT_GROUP } from "../src/lib/constants";
import { OTHER_COUNT_GROUP, OTHER_INGREDIENT_CATEGORY, type IngredientListKind } from "../src/lib/ingredient-lists";
import type { NamedItem } from "../src/lib/named-list";
import { PUREE_CATEGORY, SYRUP_CATEGORY } from "../src/lib/recipe-pump";
import * as s from "../src/server/db/schema";

import { altin } from "./helpers/para-altin";
import { girisYap, kur, type Ortam } from "./helpers/para-altin-db";

const URL_ = process.env.DIL_AYARLAR_LISTE_TEST_DATABASE_URL;
type Sonuc = { ok: true; data: unknown } | { ok: false; error: string };

describe("Ayarlar'ın liste, asistan ve site sınaması eylemleri kaydedenin dilinde", { skip: !URL_ && "DIL_AYARLAR_LISTE_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  let kisi = 0;
  /** Sahte bağlantıların sıradaki sonucu */
  let site: { status: string; error?: string }[] = [];

  before(async () => {
    o = await kur(URL_!, `lm_dil_ayarlar_liste_${process.pid}`, "yok");
    process.env.LADMIN_ANA_ADMIN = "asil@ornek.com";
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("../src/server/karaoke/sync", { syncKaraoke: async () => site[0] });
    stub("../src/server/site-menu/sync", { syncSiteMenu: async () => site[1] });
    stub("../src/server/site-orders/sync", { syncSiteOrders: async () => site[2] });
    stub("../src/server/site-sales/sync", { syncSiteSales: async () => (site[3].status === "error" ? { status: "error", results: [{ status: "ok" }, site[3]] } : site[3]) });
    [{ id: kisi }] = await o.db.insert(s.users).values({ email: "alex@ornek.com", name: "Alex Full", role: "admin", passwordHash: "x" }).returning({ id: s.users.id });
    // Kişinin yazdığı şube adı: ret ve kayıtta olduğu gibi
    await o.db.update(s.branches).set({ name: "North" }).where(eq(s.branches.id, "tuzla"));
  });
  after(async () => {
    await o?.kapat();
  });

  /** Her koşu aynı kayıtlarla başlar: listelerin tohumu, iki kullanılan satır, bağlı harcama ve kural */
  let tohum: { kategori: (typeof s.ingredientCategories.$inferSelect)[]; grup: (typeof s.countGroups.$inferSelect)[]; fatura: (typeof s.invoiceCategories.$inferSelect)[] } | null = null;
  const basa = async () => {
    const { db } = o;
    tohum ??= { kategori: await db.select().from(s.ingredientCategories), grup: await db.select().from(s.countGroups), fatura: await db.select().from(s.invoiceCategories) };
    for (const t of [s.ingredientCategories, s.countGroups, s.invoiceCategories]) await db.delete(t);
    await db.insert(s.ingredientCategories).values(tohum.kategori);
    await db.insert(s.countGroups).values(tohum.grup);
    await db.insert(s.invoiceCategories).values(tohum.fatura);
    await db.execute(sql`TRUNCATE activity_log RESTART IDENTITY CASCADE`);
  };
  const kayitlar = async () => (await o.db.select({ kim: s.activityLog.userName, islem: s.activityLog.action, ayrinti: s.activityLog.detail, sube: s.activityLog.branchId }).from(s.activityLog).orderBy(s.activityLog.id)).map((r) => ({ ...r }));

  /** Kişinin seçtiği dille (seçmediyse null) Ayarlar'ın bu bölümlerinden yapılan işler */
  async function senaryo(dil: Dil | null) {
    await o.db.update(s.users).set({ locale: dil }).where(eq(s.users.id, kisi));
    await basa();
    await girisYap(o, kisi, ALL_BRANCHES);
    const { tutucuyla } = await import("../src/server/auth/istek-tutucusu");
    const L = await import("../src/server/actions/ingredient-lists");
    const F = await import("../src/server/actions/invoice-categories");
    const A = await import("../src/server/actions/asistan-ses");
    const S = await import("../src/server/actions/site-links");
    const ret: Record<string, string> = {};
    const red = async (ad: string, is: () => Promise<Sonuc>) => {
      const r = await tutucuyla(is);
      assert.equal(r.ok, false, `${ad}: reddedilmeliydi`);
      if (!r.ok) ret[ad] = r.error;
    };
    const ok = async (ad: string, is: () => Promise<Sonuc>) => {
      const r = await tutucuyla(is);
      assert.ok(r.ok, `${ad}: ${JSON.stringify(r)}`);
      return r.data;
    };

    // ---- Hammadde kategorileri ve sayım grupları
    const tablo = (k: IngredientListKind) => (k === "kategori" ? s.ingredientCategories : s.countGroups);
    const liste = async (k: IngredientListKind): Promise<NamedItem[]> => {
      const t = tablo(k);
      return o.db.select({ key: t.key, name: t.name, active: t.active }).from(t).orderBy(t.sortOrder);
    };
    const yaz = async (k: IngredientListKind, degistir: (r: NamedItem[]) => void, ek: string[] = []) => {
      const seen = await liste(k);
      const satir = seen.map((r) => ({ ...r }));
      degistir(satir);
      return L.saveIngredientList(k, [...satir, ...ek.map((name) => ({ key: null, name, active: true }))], seen);
    };
    const ad = (key: string, name: string) => (r: NamedItem[]) => void Object.assign(r.find((x) => x.key === key)!, { name });
    const pasif = (key: string) => (r: NamedItem[]) => void Object.assign(r.find((x) => x.key === key)!, { active: false });
    const kullanilan = async (k: IngredientListKind) => {
      const c = k === "kategori" ? s.ingredients.category : s.ingredients.countGroup;
      const n = await o.db.select({ v: c, n: sql<number>`count(*)`.mapWith(Number) }).from(s.ingredients).groupBy(c);
      const ozel = new Set<string>([PACKAGING_CATEGORY, SYRUP_CATEGORY, PUREE_CATEGORY, PACKAGING_COUNT_GROUP, OTHER_INGREDIENT_CATEGORY, OTHER_COUNT_GROUP]);
      return n.filter((x) => x.v && !ozel.has(x.v)).sort((a, b) => b.n - a.n || String(a.v).localeCompare(String(b.v), "tr"))[0].v!;
    };
    for (const k of ["kategori", "sayim-grubu"] as const) {
      const [birinci] = await liste(k);
      await red(`${k}: ad yok`, () => yaz(k, ad(birinci.key, "  ")));
      await red(`${k}: ad uzun`, () => yaz(k, ad(birinci.key, "x".repeat(200))));
      await red(`${k}: ad işaretle`, () => yaz(k, ad(birinci.key, "-tea")));
      await red(`${k}: ad yasak işaretli`, () => yaz(k, ad(birinci.key, "Tea*")));
      await red(`${k}: ad metin değil`, () => L.saveIngredientList(k, [{ key: null, name: 5 as never, active: true }], []));
      await red(`${k}: iki kez`, () => yaz(k, () => {}, ["Tea", "tea"]));
      await red(`${k}: pasif olmaz`, () => yaz(k, pasif(k === "kategori" ? OTHER_INGREDIENT_CATEGORY : OTHER_COUNT_GROUP)));
      await red(`${k}: bayat`, () => L.saveIngredientList(k, [{ key: null, name: "Tea", active: true }], []));
      await red(`${k}: eski sayfa`, () => L.saveIngredientList(k, [{ key: null, name: "Tea", active: true }], undefined as never));
      await red(`${k}: yok`, () => L.deleteIngredientListItem(k, "Olmayan"));
      await red(`${k}: yerleşik`, () => L.deleteIngredientListItem(k, k === "kategori" ? PACKAGING_CATEGORY : PACKAGING_COUNT_GROUP));
      await red(`${k}: yerleşik, pasif de olmaz`, () => L.deleteIngredientListItem(k, k === "kategori" ? OTHER_INGREDIENT_CATEGORY : OTHER_COUNT_GROUP));
      const dolu = await kullanilan(k);
      await red(`${k}: kullanılıyor`, () => L.deleteIngredientListItem(k, dolu));
      await ok(`${k}: ekle`, () => yaz(k, () => {}, ["Tea"]));
      await ok(`${k}: değiştir`, () => yaz(k, (r) => (ad("Tea", "Leaf tea")(r), pasif("Tea")(r), void r.unshift(r.pop()!)), ["Spices"]));
      await ok(`${k}: aç`, () => yaz(k, (r) => void Object.assign(r.find((x) => x.key === "Tea")!, { active: true })));
      await red(`${k}: ilk ad`, () => yaz(k, () => {}, ["Tea"]));
      await ok(`${k}: sil`, () => L.deleteIngredientListItem(k, "Spices"));
    }
    await red("sayim-grubu: ayrılmış ad", () => yaz("sayim-grubu", () => {}, ["DİĞER"]));

    // ---- Fatura kategorileri
    const fatura = () => o.db.select({ key: s.invoiceCategories.key, name: s.invoiceCategories.name, role: s.invoiceCategories.role, active: s.invoiceCategories.active }).from(s.invoiceCategories).orderBy(s.invoiceCategories.sortOrder);
    type F1 = Awaited<ReturnType<typeof fatura>>[number];
    const faturaYaz = async (degistir: (r: F1[]) => void, ek: { name: string; role: F1["role"] | null }[] = []) => {
      const seen = await fatura();
      const satir = seen.map((r) => ({ ...r }));
      degistir(satir);
      // Var olan kategorinin yeri gönderilmez (form da göndermez)
      return F.saveInvoiceCategories([...satir.map((r) => ({ ...r, role: null })), ...ek.map((e) => ({ key: null, active: true, ...e }))], seen);
    };
    const [ilk] = await fatura();
    const fAd = (key: string, p: Partial<F1>) => (r: F1[]) => void Object.assign(r.find((x) => x.key === key)!, p);
    await red("fatura: ad yok", () => faturaYaz(fAd(ilk.key, { name: "" })));
    await red("fatura: ad metin değil", () => F.saveInvoiceCategories([{ key: null, name: 5 as never, role: "gider", active: true }], []));
    await red("fatura: süzgeç adı", () => faturaYaz(() => {}, [{ name: "mal", role: "gider" }]));
    await red("fatura: yer yok", () => faturaYaz(() => {}, [{ name: "Stationery", role: null }]));
    await red("fatura: yer geçersiz", () => faturaYaz(() => {}, [{ name: "Stationery", role: "yok" as never }]));
    await red("fatura: iki kez", () => faturaYaz(() => {}, [{ name: "Stationery", role: "gider" }, { name: "stationery", role: "gider" }]));
    await red("fatura: pasif olmaz", () => faturaYaz(fAd("Diğer", { active: false })));
    await red("fatura: bayat", () => F.saveInvoiceCategories([{ key: null, name: "Stationery", role: "gider", active: true }], []));
    await red("fatura: eski sayfa", () => F.saveInvoiceCategories([{ key: null, name: "Stationery", role: "gider", active: true }], undefined as never));
    await red("fatura: yok", () => F.deleteInvoiceCategory("Olmayan"));
    await red("fatura: yerleşik", () => F.deleteInvoiceCategory("Hizmet"));
    await red("fatura: yerleşik, pasif de olmaz", () => F.deleteInvoiceCategory("Diğer"));
    await ok("fatura: ekle", () => faturaYaz(() => {}, [{ name: "Stationery", role: "gider" }, { name: "Side project", role: "kafe_disi" }]));
    await ok("fatura: değiştir", () => faturaYaz((r) => (fAd("Stationery", { name: "Office supplies", active: false })(r), void r.unshift(r.pop()!)), [{ name: "Beans", role: "mal" }]));
    await red("fatura: ilk ad", () => faturaYaz(() => {}, [{ name: "Stationery", role: "gider" }]));
    await o.db.insert(s.parasutCategoryRules).values([1, 2].map((n) => ({ matchType: "supplier" as const, pattern: `kural-${n}`, category: "Side project" })));
    await red("fatura: kullanılıyor", () => F.deleteInvoiceCategory("Side project"));
    await o.db.delete(s.parasutCategoryRules).where(eq(s.parasutCategoryRules.category, "Side project"));
    await ok("fatura: sil", () => F.deleteInvoiceCategory("Side project"));

    // ---- Asistan
    const ayar = { enabled: true, deneme: false, denemeSubesi: null, roller: ["admin", "manager"] as ("admin" | "manager")[], gunlukSinir: 12, mikrofon: true, binKrediUsd: 0.22, isletmeAdi: "Example Ltd" };
    await red("asistan: rol yok", () => A.updateAsistanSes({ ...ayar, roller: [] }));
    await red("asistan: sınır", () => A.updateAsistanSes({ ...ayar, gunlukSinir: 0 }));
    await red("asistan: sınır sayı değil", () => A.updateAsistanSes({ ...ayar, gunlukSinir: null as never }));
    await red("asistan: sınır buçuklu", () => A.updateAsistanSes({ ...ayar, gunlukSinir: 1.5 }));
    await red("asistan: oran sıfır", () => A.updateAsistanSes({ ...ayar, binKrediUsd: 0 }));
    await red("asistan: oran büyük", () => A.updateAsistanSes({ ...ayar, binKrediUsd: 5000 }));
    await red("asistan: ad uzun", () => A.updateAsistanSes({ ...ayar, isletmeAdi: "x".repeat(500) }));
    await red("asistan: şube yazımı", () => A.updateAsistanSes({ ...ayar, denemeSubesi: "?" }));
    await red("asistan: şube yok", () => A.updateAsistanSes({ ...ayar, denemeSubesi: "yok" }));
    await red("asistan: şube seçilmedi", () => A.updateAsistanSes({ ...ayar, deneme: true }));
    await red("asistan: aylık sınır aralığı", () => A.updateAsistanSes({ ...ayar, aylikTavanUsd: 0 }));
    await red("asistan: aylık sınırı asıl yönetici değiştirir", () => A.updateAsistanSes({ ...ayar, aylikTavanUsd: 250 }));
    await red("asistan: kredi fiyatını asıl yönetici değiştirir", () => A.updateAsistanSes({ ...ayar, binKrediUsd: 0.5 }));
    // Değişmeyen sınır ve fiyat öteki yöneticiyi durdurmaz; asıl yönetici değiştirir, öteki yöneticinin kaydı ikisini de korur
    const asilOlarak = async (girdi: Parameters<typeof A.updateAsistanSes>[0]) => {
      const asil = process.env.LADMIN_ANA_ADMIN;
      process.env.LADMIN_ANA_ADMIN = "alex@ornek.com";
      try {
        return ((await A.updateAsistanSes(girdi)) as { data: { aylikTavanUsd: number } }).data.aylikTavanUsd;
      } finally {
        process.env.LADMIN_ANA_ADMIN = asil;
      }
    };
    const oncekiKayitlar = (await o.db.select({ id: s.activityLog.id }).from(s.activityLog)).map((r) => r.id);
    assert.equal(await asilOlarak({ ...ayar, aylikTavanUsd: 250 }), 250);
    const { binKrediUsd: _, ...oteki } = ayar;
    for (const girdi of [ayar, oteki]) {
      const { data } = (await A.updateAsistanSes(girdi)) as { data: { aylikTavanUsd: number; binKrediUsd: number | null } };
      assert.deepEqual([data.aylikTavanUsd, data.binKrediUsd], [250, 0.22]);
    }
    for (const binKrediUsd of [0.000001, null]) assert.equal((await A.updateAsistanSes({ ...ayar, binKrediUsd })).ok, false, "fiyatı düşürmek sınırı dolaylı kaldırırdı");
    assert.equal(await asilOlarak({ ...ayar, aylikTavanUsd: 100 }), 100);
    await o.db.delete(s.activityLog).where(notInArray(s.activityLog.id, [0, ...oncekiKayitlar]));
    const saklanan = await ok("asistan: aç", () => A.updateAsistanSes({ ...ayar, aylikTavanUsd: 100 }));
    await ok("asistan: deneme", () => A.updateAsistanSes({ ...ayar, deneme: true, denemeSubesi: "tuzla", mikrofon: false }));

    // ---- laffogato.net bağlantıları
    delete process.env.KARAOKE_SYNC_SECRET;
    await red("site: kurulmamış", () => S.testSiteLinks());
    process.env.KARAOKE_SYNC_SECRET = "uydurma-anahtar-en-az-otuz-iki-karakter";
    site = [{ status: "ok" }, { status: "ok" }, { status: "ok" }, { status: "ok" }];
    const saglam = await ok("site: sağlam", () => S.testSiteLinks());
    site = [
      { status: "error", error: "Site yanıt vermedi (HTTP 502)" },
      { status: "error", error: "Site 8 saniyede yanıt vermedi" },
      { status: "error" },
      { status: "error", error: "Sitenin satış yanıtı okunamadı" },
    ];
    const bozuk = await ok("site: bozuk", () => S.testSiteLinks());
    delete process.env.KARAOKE_SYNC_SECRET;

    return { ret, saglam, bozuk, saklanan, listeler: { kategori: await liste("kategori"), grup: await liste("sayim-grubu"), fatura: await fatura() }, kayit: await kayitlar() };
  }

  test("Türkçesi çevrilmeden önceki gibi", async () => {
    const { listeler, ...is } = await senaryo(null);
    // Kayda yalnız testin eklediği satırlar girer (sırasıyla): tohumun satırları listenin kendi testlerinde
    const eklenen = (l: readonly { key: string }[], ilk: readonly { key: string }[]) => l.flatMap((r, i) => (ilk.some((x) => x.key === r.key) ? [] : [{ sira: i + 1, ...r }]));
    altin("dil-ayarlar-liste/eylemler", { ...is, eklenen: { kategori: eklenen(listeler.kategori, tohum!.kategori), grup: eklenen(listeler.grup, tohum!.grup), fatura: eklenen(listeler.fatura, tohum!.fatura) } });
  });

  test("İngilizce kaydedende ret ve bağlantı hatası İngilizce; yazılan satır, saklanan ayar ve işlem geçmişi Türkçe seçenle aynı", async () => {
    const tr = await senaryo(null);
    const en = await senaryo("en");
    assert.deepEqual(en.listeler, tr.listeler, "listeye yazılan satır");
    assert.deepEqual(en.saklanan, tr.saklanan);
    assert.deepEqual(en.kayit, tr.kayit, "işlem geçmişi kişinin diline bağlı değil");
    for (const satir of ["Hammadde kategorileri güncellendi", "Sayım grubu eklendi", "Fatura kategorisi silindi", "Asistan ayarı", "laffogato.net bağlantıları sınandı"]) assert.ok(en.kayit.some((k) => k.islem === satir), satir);
    assert.ok(en.kayit.some((k) => k.ayrinti === "Stationery (Gider), Side project (Kafe dışı)"), "yer Türkçe adıyla");

    assert.deepEqual(Object.keys(en.ret), Object.keys(tr.ret));
    /** Kayıttaki adlar (tohumun satırları) İngilizce cümlede olduğu gibi durur */
    const adsiz = (t: string) => t.replace(/“[^”]*”/g, "“X”");
    const kalan = Object.entries(en.ret).flatMap(([ad, t]) => (turkceKalanlar(adsiz(t), TURKCE_ASCII).length ? [`${ad}: ${t}`] : []));
    assert.deepEqual(kalan, []);
    assert.deepEqual(Object.keys(en.ret).filter((ad) => en.ret[ad] === tr.ret[ad]), [], "her ret çevrildi");
    assert.deepEqual(
      ["kategori: ad yok", "sayim-grubu: ad metin değil", "kategori: iki kez", "sayim-grubu: bayat", "kategori: yerleşik", "sayim-grubu: yerleşik, pasif de olmaz", "fatura: ilk ad", "fatura: kullanılıyor", "asistan: sınır", "asistan: şube seçilmedi"].map((ad) => en.ret[ad]),
      [
        "Category name is required",
        "Name is required",
        "“tea” is written twice; every category needs a different name",
        "The count group list changed while you were editing. The current list is loading and what you entered is still here; check it and save again",
        "“Ambalaj” can’t be deleted. Packaging is kept apart from wastage and counts as packaging in recipes; make it inactive if you don’t use it",
        "“DİĞER GIDA ÜRÜNLERİ” can’t be deleted. This group is suggested for ingredients with no known group",
        "“Stationery” is the original name of the category “Office supplies”; enter a different name",
        "The category “Side project” is used by 2 Paraşüt rules; make it inactive instead of deleting it (past months stay as they are)",
        "Between 1 and 100",
        "To turn the assistant on in trial mode, choose the trial branch",
      ],
    );
    assert.deepEqual(en.saglam, tr.saglam);
    assert.deepEqual((en.bozuk as { key: string; error: string }[]).map((c) => [c.key, c.error]), [
      ["karaoke", "The website didn’t answer (HTTP 502)"],
      ["menu", "The website didn’t answer within 8 seconds"],
      ["orders", "Unknown error"],
      ["sales", "The site’s sales response couldn’t be read"],
    ]);
  });
});
