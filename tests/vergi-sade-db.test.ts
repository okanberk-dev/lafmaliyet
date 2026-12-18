// Sade Vergi gerçek Postgres'te (şartname: vergi-spec.md; saf kurallar tests/vergi-sade.test.ts). Kurulum para altın
// testlerinin veritabanıdır (tests/helpers/para-altin-db.ts): başlangıç verisi (kafe), Tuzla ve Marina'nın ayrı kayıtları,
// ülkesi KE, para birimi KES olan Nairobi (işaretli 777.777'lik verisiyle); saat 25 Kasım 2026 09:30 (İstanbul), geçen ay
// Ekim. Üstüne bu testin eki: eski Vergi bölümünden kalan bordro kaydı (`tax.settings`), Ekim'e fatura (Türk lirası,
// karaoke box) ve harcamalar (Türk lirası, Nairobi), Ödemeler'e muhtasar (işletme geneli) ve Nairobi'nin KDV hatırlatıcısı.
// Nairobi'nin faturası yok: fatura yabancı para birimli şubeye yazılamaz (src/lib/invoice-branch.ts), "Tümü"nün faturaları
// Türk lirasıdır (Gelir-gider ve muhasebe paketiyle aynı kapsam).
//
// Denetlenen:
// 1. Şirket tipi seçilmemişken kâr ve geçici vergi rakamsız; KDV ve maaş rakamlı.
// 2. Şirket tipinin kaydı (src/server/actions/sirket-tipi.ts saveCompanyType): yalnız yönetici; kayıt bordro ve eski Vergi
//    alanlarını koruyarak birleştirilir, bordronun kaydı da şirket tipini korur; işlem geçmişine "Ayarlar" olarak şubesiz;
//    değişmeyen değer yazılmaz; yanlış değer ve Nairobi seçiliyken reddedilir, hiçbir şey yazılmaz.
// 3. Ekran verisi (src/server/data/vergi.ts loadVergiEkrani) kafe verisiyle: KDV'nin alış tarafı muhasebe paketinin
//    faturaları ve harcamalarıyla (karaoke box ve ortak adına alınanlar hariç), kâr Gelir-gider'in yıl toplamıyla, maaş
//    bordroyla aynı; Ekim'e eklenen Türk lirası kayıtları alışa kuruşu kuruşuna girer, tevkifat KDV-2'ye.
// 4. Nairobi dışarıda: işaretli tutarı hiçbir yerde yok; para birimi Türk lirası olsaydı girerdi (koşul sorgudadır);
//    şube seçimi (Tuzla, Marina, Tümü) rakamı değiştirmez.
// 5. Doğrudan yurt dışına ödenen sabit gider (Meta reklamı): KDV'si KDV-2'ye girer ve aynı ay indirilir (alışın faturalı
//    satırı değişmez); KDV-2'nin son günü ve takvim satırı çıkar; Nairobi'nin yurt dışı sabit gideri girmez.
// 6. Takvimde KDV-2 yalnız tevkifatlı alışı ya da yurt dışı hizmeti olan ayda (Kasım: yürürlükteki yurt dışı sabit gider
//    ya da kaydedilmiş tevkifatlı fatura); kartlar ve öbür satırlar ay kümesinden bağımsız.
//
// VERGI_SADE_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi
// geçici veritabanını (lm_vergi_<pid>) açar, sonunda siler.
// Çalıştırma: VERGI_SADE_TEST_DATABASE_URL=postgres://postgres@localhost:5432/postgres npx tsx --test tests/vergi-sade-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";

import { payrollFromModel } from "../src/lib/bordro/payroll";
import { parsePayrollSettings, PAYROLL_SETTINGS_KEY } from "../src/lib/bordro/settings";
import { ALL_BRANCHES } from "../src/lib/branches";
import { yearTotals } from "../src/lib/calc/insights";
import { sumKurus } from "../src/lib/money";
import { siteVat } from "../src/lib/site-sales/calc";
import { kdvZinciri, oranliVergi, yuzlukYuvarla as Y } from "../src/lib/vergi/hesap";
import type { VergiEkrani, VergiKarti } from "../src/lib/vergi/kartlar";
import { SIRKET_TIPINI_SECIN } from "../src/lib/vergi/kartlar";
import * as s from "../src/server/db/schema";

import { girisYap, KENYA, KENYA_IZ, kur, type Ortam } from "./helpers/para-altin-db";
import { SEPARATE_CATEGORIES } from "./helpers/fatura-kategorileri";

const SERVER_URL = process.env.VERGI_SADE_TEST_DATABASE_URL;
const skip = !SERVER_URL && "VERGI_SADE_TEST_DATABASE_URL yok";

const EKIM = "2026-10";
const EKIM_GUNU = "2026-10-15";

/** Eski Vergi bölümünden kalan kayıt: bordro alanları ve bordroya ait olmayan eski alanlar */
const ESKI_KAYIT = {
  periodStart: "2026-06-25",
  minWageSupport: false,
  muhtasarQuarterly: true,
  carriedLoss: { amount: 1000, note: "", by: "", date: "" },
  overrides: { "damga.gecici": { value: 820, note: "", by: "", date: "" } },
};

/** Ekim'e eklenen Türk lirası kayıtlarının KDV'si: fatura 10.000 + tevkifatlı fatura 2.000 + harcama 5.000 + ortak harcama 1.000 */
const TL_ALIS_KDV = 18_000;
/** Tevkifatlı faturanın kesilen KDV'si (ödenecek 11.000 = net 10.000 + 1.000) */
const TEVKIFAT = 1_000;
/** Nairobi'nin Ekim'deki harcama KDV'si (Türk lirası olsaydı alışa girerdi) */
const KENYA_ALIS_KDV = 7_700;

describe("sade vergi: veritabanında", { skip }, () => {
  let o: Ortam;
  const actions = () => import("../src/server/actions/sirket-tipi");
  const ekran = async () => (await import("../src/server/data/vergi")).loadVergiEkrani();
  const kayit = async () => (await o.db.select().from(s.integrationState).where(eq(s.integrationState.key, PAYROLL_SETTINGS_KEY)))[0]?.value;
  const gecmis = () => o.db.select().from(s.activityLog);
  const kart = (e: VergiEkrani, key: string): VergiKarti => {
    const k = e.kartlar.find((x) => x.key === key);
    assert.ok(k, `${key} kartı yok`);
    return k;
  };
  const satir = (k: VergiKarti, etiket: string) => k.satirlar.find((x) => x.etiket === etiket)?.tutar ?? null;
  type Model = Awaited<ReturnType<typeof import("../src/server/data/dataset").loadModel>>;
  /**
   * KDV zinciri muhasebe paketinin faturaları ve harcamalarıyla: hesap döneminin ayından (Haziran) Ekim'e. `ekAlis` ayın
   * alışına eklenen (yurt dışı hizmetin KDV'si)
   */
  const paketZinciri = async (model: Model, ekAlis: (m: string) => number = () => 0) => {
    const { loadPackageData } = await import("../src/server/muhasebe/paket");
    const zincir = [];
    for (const m of ["2026-06", "2026-07", "2026-08", "2026-09", EKIM]) {
      const p = await loadPackageData(m);
      const say = <T extends { held?: boolean; accountDate: string }>(xs: T[]) => xs.filter((x) => !x.held && x.accountDate.slice(0, 7) === m);
      const st = model.settingsAt(m);
      const site = model.siteSales(m);
      zincir.push({
        month: m,
        satis: (model.posNet(m)?.vat ?? 0) + (site ? siteVat(site, st.kdv, st.kdvHizmet) : 0),
        alis: sumKurus([...say(p.invoices).filter((i) => !SEPARATE_CATEGORIES.includes(i.category)).map((i) => i.vat), ...say(p.expenses).map((x) => x.vat ?? 0), ekAlis(m)]),
      });
    }
    return kdvZinciri(zincir);
  };

  before(async () => {
    o = await kur(SERVER_URL!, `lm_vergi_${process.pid}`, "verili");
    await o.db
      .insert(s.integrationState)
      .values({ key: PAYROLL_SETTINGS_KEY, value: ESKI_KAYIT })
      .onConflictDoUpdate({ target: s.integrationState.key, set: { value: ESKI_KAYIT } });
    // Ödemeler: işletme geneli muhtasar (Türk lirası) ve Nairobi'nin KDV hatırlatıcısı (yurt dışı: takvimi karşılamaz)
    await o.db.insert(s.reminders).values([
      { title: "Muhtasar ve prim hizmet beyannamesi", kind: "vergi", dueDate: "2026-11-26", anchorDate: "2026-11-26", repeat: "monthly", branchId: null },
      { title: "Nairobi KDV beyannamesi", kind: "vergi", dueDate: "2026-11-28", anchorDate: "2026-11-28", repeat: "monthly", branchId: KENYA.id },
    ]);
  });
  after(async () => {
    await o?.kapat();
  });

  test("şirket tipi seçilmemişken kâr ve geçici vergi rakamsız; KDV ve maaş rakamlı", async () => {
    const e = await ekran();
    assert.equal(e.sirket.tip, null);
    for (const key of ["kar", "gecici"]) {
      assert.equal(kart(e, key).tutar, null, `${key}: rakam var`);
      assert.equal(kart(e, key).rakamsiz, SIRKET_TIPINI_SECIN);
    }
    assert.equal(typeof kart(e, "kdv").tutar, "number", "KDV kartı rakamsız");
    assert.equal(kart(e, "kdv").donem, "Ekim 2026");
    assert.equal(typeof kart(e, "maas").tutar, "number", "maaş kartı rakamsız");
    assert.ok(!e.takvim.satirlar.some((r) => r.tur === "gecici" || r.tur === "kurumlar"), "tip yokken geçici ya da kurumlar vergisi satırı");
  });

  test("şirket tipi kaydı: yönetici, bordro ve eski alanlar korunur, işlem geçmişine şubesiz düşer", async () => {
    const { saveCompanyType } = await actions();
    await girisYap(o, o.users.admin, "tuzla");
    const once = (await gecmis()).length;
    const res = await saveCompanyType({ companyType: "limited", firstActivity: "ilk", foundedYear: 2026 });
    assert.ok(res.ok, `kayıt reddedildi: ${res.ok ? "" : res.error}`);
    const degisiklik = ["Şirket tipi: Seçilmedi → Limited şirket", "Şirket ilk kez kuruldu: yanıtsız → evet", "Kuruluş yılı: yok → 2026"];
    assert.deepEqual(res.data.changes, degisiklik);
    assert.deepEqual(await kayit(), { ...ESKI_KAYIT, companyType: "limited", firstActivity: "ilk", foundedYear: 2026 });
    const log = await gecmis();
    assert.equal(log.length, once + 1, "işlem geçmişi satırı yok");
    const son = log.at(-1)!;
    assert.deepEqual([son.action, son.detail, son.branchId], ["Ayarlar", degisiklik.join(", "), null]);

    // Aynı değer: yazılmaz, işlem geçmişine düşmez
    const ayni = await saveCompanyType({ companyType: "limited" });
    assert.ok(ayni.ok && ayni.data.changes.length === 0, "değişmeyen değer yazıldı");
    assert.equal((await gecmis()).length, once + 1, "değişmeyen değer işlem geçmişine düştü");

    // Bordronun kaydı şirket tipini korur
    const { savePayrollSettings } = await import("../src/server/actions/payroll-settings");
    const bordro = await savePayrollSettings({ periodStart: "2026-06-25", minWageSupport: true });
    assert.ok(bordro.ok, `bordro kaydı reddedildi: ${bordro.ok ? "" : bordro.error}`);
    const sonra = (await kayit()) as Record<string, unknown>;
    assert.deepEqual([sonra.companyType, sonra.firstActivity, sonra.foundedYear, sonra.minWageSupport], ["limited", "ilk", 2026, true]);
    assert.deepEqual([sonra.carriedLoss, sonra.overrides, sonra.muhtasarQuarterly], [ESKI_KAYIT.carriedLoss, ESKI_KAYIT.overrides, true], "eski alanlar silindi");
  });

  test("yönetici olmayan yönlendirilir; yanlış değer ve Nairobi seçiliyken reddedilir; hiçbir şey yazılmaz", async () => {
    const { saveCompanyType } = await actions();
    const onceKayit = await kayit();
    const onceGecmis = (await gecmis()).length;
    for (const [kim, secim] of [
      [o.users.marinaManager, "marina"],
      [o.users.tuzlaStaff, "tuzla"],
    ] as const) {
      await girisYap(o, kim, secim);
      await assert.rejects(saveCompanyType({ companyType: "sahis" }), (e: Error) => e.message === "NEXT_REDIRECT", `${kim}: yönlendirilmedi`);
    }
    await girisYap(o, o.users.admin, "tuzla");
    const yanlis = await saveCompanyType({ companyType: "kooperatif" } as never);
    assert.deepEqual(yanlis, { ok: false, error: "Şirket tipi şahıs, limited ya da anonim olmalı" });
    const yil = await saveCompanyType({ companyType: "anonim", firstActivity: "ilk", foundedYear: 2027 });
    assert.deepEqual(yil, { ok: false, error: "Kuruluş yılı 2026'den sonra olamaz" });
    await girisYap(o, o.users.admin, KENYA.id);
    const kenya = await saveCompanyType({ companyType: "sahis" });
    assert.deepEqual(kenya, { ok: false, error: "Ayarlar bu şubenin para biriminde henüz kullanılamıyor" });
    assert.deepEqual(await kayit(), onceKayit, "reddedilen kayıt yazıldı");
    assert.equal((await gecmis()).length, onceGecmis, "reddedilen kayıt işlem geçmişine düştü");
  });

  test("Ekim'e eklenen Türk lirası kayıtları alışa kuruşu kuruşuna girer; karaoke box ve Nairobi girmez; tevkifat KDV-2'ye", async () => {
    const once = kart(await ekran(), "kdv");
    const kdv2Once = satir(once, "KDV-2 (tevkifat)") ?? 0;
    const fatura = (supplier: string, category: string, amount: number, vat: number, payable: number, branchId: string | null) => ({
      date: EKIM_GUNU,
      supplier,
      category,
      amount,
      vat,
      payable,
      branchId,
      description: `${supplier} faturası`,
    });
    await o.db.insert(s.invoices).values([
      fatura("Vergi Testi Gıda", "Hammadde & İçecek", 50_000, 10_000, 60_000, "tuzla"),
      // Tevkifatlı: KDV 2.000, tedarikçiye 1.000 (ödenecek 11.000 = net 10.000 + 1.000)
      fatura("Vergi Testi Temizlik", "Hammadde & İçecek", 10_000, 2_000, 11_000, null),
      fatura("Vergi Testi Karaoke", SEPARATE_CATEGORIES[0], 150_000, 30_000, 180_000, null),
    ]);
    const [{ id: cat }] = await o.db.select({ id: s.expenseCategories.id }).from(s.expenseCategories).orderBy(s.expenseCategories.id).limit(1);
    await o.db.insert(s.expenseEntries).values([
      { date: EKIM_GUNU, categoryId: cat, amount: 30_000, vat: 5_000, description: "Vergi testi harcaması", branchId: "marina" },
      { date: EKIM_GUNU, categoryId: cat, amount: 6_000, vat: 1_000, description: "Vergi testi ortak harcama", branchId: null },
      { date: EKIM_GUNU, categoryId: cat, amount: 46_200, vat: 7_700, description: "Nairobi harcaması", branchId: KENYA.id },
    ]);
    const sonra = kart(await ekran(), "kdv");
    const alis = "Alışların KDV'si (fatura ve harcama)";
    assert.equal(satir(sonra, alis)! - satir(once, alis)!, TL_ALIS_KDV, "alışın KDV'si yalnız Türk lirası kayıtlarıyla artmalı");
    assert.equal(satir(sonra, "KDV-2 (tevkifat)"), kdv2Once + TEVKIFAT);
    assert.ok(
      sonra.sonGunler.some((g) => g.etiket === "KDV-2 (tevkifat)" && g.tarih === "2026-11-25"),
      `KDV-2'nin son günü yok: ${JSON.stringify(sonra.sonGunler)}`,
    );
  });

  test("kafe verisiyle tutarlar: alış muhasebe paketiyle, kâr Gelir-gider'in yıl toplamıyla, maaş bordroyla aynı", async () => {
    const e = await ekran();
    const { loadModel } = await import("../src/server/data/dataset");
    const model = await loadModel({ scope: ALL_BRANCHES });
    const ayar = parsePayrollSettings(await kayit());

    // KDV zinciri: hesap döneminin ayından (Haziran) Ekim'e; alış muhasebe paketinin faturaları ve harcamalarından
    const ekim = (await paketZinciri(model)).at(-1)!;
    const kdv = kart(e, "kdv");
    assert.equal(satir(kdv, "Alışların KDV'si (fatura ve harcama)"), Y(ekim.alis));
    assert.equal(satir(kdv, "Satışların KDV'si"), Y(ekim.satis));
    assert.equal(kdv.tutar, Y(ekim.odenecek));
    assert.ok(ekim.alis > TL_ALIS_KDV, `Ekim'in alış KDV'si kafe verisini içermiyor: ${ekim.alis}`);

    // Kâr: Gelir-gider'in 2026 toplamı, limited %25; asgari muaf (ilk kuruluş 2026)
    const kar = yearTotals(model, 2026).profit;
    const k = kart(e, "kar");
    assert.equal(satir(k, "Bugüne kadarki kâr (Gelir-gider)"), Y(kar));
    assert.equal(k.tutar, Y(oranliVergi(kar, 0.25)));
    assert.equal(k.satirlar.find((x) => x.etiket.startsWith("Asgari"))?.not, "Muaf: ilk 3 hesap dönemi (2026–2028)");
    assert.equal(k.sonGunler[0]?.tarih, "2027-04-30");
    // Geçici vergi: 2026/3 (Temmuz–Eylül; hesap dönemi Haziran'da başladı), son gün 17 Kasım
    const g = kart(e, "gecici");
    assert.equal(g.donem, "2026/3. dönem");
    assert.equal(g.sonGunler[0]?.tarih, "2026-11-17");
    assert.equal(typeof g.tutar, "number");

    // Maaş: Ekim bordrosu (Tuzla, Marina ve kafe personeli; Nairobi'ninki yok)
    const t = payrollFromModel(model, 2026, ayar).get(EKIM)?.totals;
    assert.ok(t, "Ekim bordrosu yok");
    const maas = kart(e, "maas");
    assert.equal(satir(maas, "Ücretin gelir vergisi"), Y(t.gv));
    assert.equal(satir(maas, "Ücretin damga vergisi"), Y(t.dv));
    assert.equal(satir(maas, "SGK primi (ayrı ödeme)"), Y(t.sgkTotal));
    assert.ok(t.people > 0, "Ekim'de bordrolu kimse yok");
    assert.equal(maas.sonGunler[0]?.tarih, "2026-11-26");

    // Takvim: Ekim'in KDV'si, KDV-2'si ve muhtasarı; muhtasar Ödemeler'de var, KDV yok (Nairobi'nin hatırlatıcısı sayılmaz)
    const satirlar = Object.fromEntries(e.takvim.satirlar.map((r) => [r.key, r]));
    assert.equal(satirlar[`muhtasar:${EKIM}`]?.odemelerde, true, "işletme geneli muhtasar hatırlatıcısı sayılmadı");
    assert.equal(satirlar[`kdv1:${EKIM}`]?.odemelerde, false, "Nairobi'nin KDV hatırlatıcısı Türk lirası takvimini karşıladı");
    assert.equal(satirlar[`kdv1:${EKIM}`]?.tutar, kdv.tutar);
    assert.equal(satirlar[`kdv1:${EKIM}`]?.gun.tarih, "2026-11-30", "28 Kasım Cumartesi → 30 Kasım Pazartesi");
    assert.ok(satirlar[`kdv2:${EKIM}`], "tevkifatlı ayda KDV-2 satırı yok");
  });

  test("Nairobi dışarıda: işaretli tutarı yok; Türk lirası olsaydı girerdi; şube seçimi rakamı değiştirmez", async () => {
    const e = await ekran();
    const metin = JSON.stringify(e);
    assert.ok(!KENYA_IZ.test(metin), "Nairobi'nin işaretli tutarı ekranda");
    assert.ok(!/Nairobi/.test(metin), "Nairobi'nin kaydı ekranda");

    const scope = await import("../src/server/branch-scope");
    for (const k of ["tuzla", "marina", KENYA.id, ALL_BRANCHES]) {
      await girisYap(o, o.users.admin, k);
      assert.deepEqual(await scope.withBranchScope(k, () => ekran()), e, `${k} seçiliyken rakam değişti`);
    }

    // Para birimi Türk lirası olsaydı: Ekim'in alışına ve yılın kârına girerdi, hatırlatıcısı KDV satırını karşılardı
    await o.db.update(s.branches).set({ currency: "TRY", country: "TR" }).where(eq(s.branches.id, KENYA.id));
    try {
      const tl = await ekran();
      const alis = "Alışların KDV'si (fatura ve harcama)";
      assert.equal(satir(kart(tl, "kdv"), alis)! - satir(kart(e, "kdv"), alis)!, KENYA_ALIS_KDV, "Türk lirası Nairobi'nin KDV'si alışa girmedi");
      assert.notEqual(satir(kart(tl, "kar"), "Bugüne kadarki kâr (Gelir-gider)"), satir(kart(e, "kar"), "Bugüne kadarki kâr (Gelir-gider)"), "Türk lirası Nairobi'nin kârı girmedi");
      assert.equal(tl.takvim.satirlar.find((r) => r.key === `kdv1:${EKIM}`)?.odemelerde, true, "Türk lirası Nairobi'nin hatırlatıcısı sayılmadı");
    } finally {
      await o.db.update(s.branches).set({ currency: KENYA.currency, country: KENYA.country }).where(eq(s.branches.id, KENYA.id));
    }
    assert.deepEqual(await ekran(), e, "Nairobi geri KES olunca ekran aynı değil");
  });

  test("yurt dışı sabit gider (Meta reklamı): KDV'si KDV-2'ye girer ve aynı ay indirilir; takvimde KDV-2; Nairobi'ninki girmez", async () => {
    const once = kart(await ekran(), "kdv");
    const alis = "Alışların KDV'si (fatura ve harcama)";
    const tevkifat = satir(once, "KDV-2 (tevkifat)");
    assert.ok(tevkifat !== null && tevkifat > 0, "önceki testin tevkifatı yok");
    // İşletme geneli, Eylül'den beri ayda 10.000 ₺; KDV oranı boş: genel bölümün varsayılanı %20 → 2.000 ₺. Nairobi'nin
    // yurt dışı hizmeti (para birimi KES) girmez
    const eklenen = await o.db
      .insert(s.fixedExpenses)
      .values([
        { name: "Vergi testi Meta reklamı", section: "genel", period: "aylik", amount: 10_000, startMonth: "2026-09", taxWithholding: "internet_reklam_yurtdisi", branchId: null },
        { name: "Nairobi yurt dışı hizmeti", section: "genel", period: "aylik", amount: 50_000, startMonth: "2026-09", taxWithholding: "yurt_disi_hizmet", branchId: KENYA.id },
      ])
      .returning({ id: s.fixedExpenses.id });
    try {
      const e = await ekran();
      const kdv = kart(e, "kdv");
      assert.equal(satir(kdv, "Yurt dışı hizmetin KDV'si"), 2_000, "10.000 × %20; Nairobi'ninki girmemeli");
      assert.equal(satir(kdv, alis), satir(once, alis), "faturaların ve harcamaların satırı değişmemeli");
      const etiket = "KDV-2 (tevkifat ve yurt dışı hizmet)";
      assert.equal(satir(kdv, etiket), tevkifat + 2_000, `KDV-2: ${JSON.stringify(kdv.satirlar)}`);
      assert.ok(
        kdv.sonGunler.some((g) => g.etiket === etiket && g.tarih === "2026-11-25"),
        `KDV-2'nin son günü yok: ${JSON.stringify(kdv.sonGunler)}`,
      );
      // Ödenecek KDV: Eylül ve Ekim'in alışına 2.000 eklenmiş zincir (aynı ay indirim)
      const { loadModel } = await import("../src/server/data/dataset");
      const model = await loadModel({ scope: ALL_BRANCHES });
      const ekim = (await paketZinciri(model, (m) => (m >= "2026-09" ? 2_000 : 0))).at(-1)!;
      assert.equal(kdv.tutar, Y(ekim.odenecek), "yurt dışı hizmetin KDV'si aynı ay indirilmedi");
      const takvim = Object.fromEntries(e.takvim.satirlar.map((r) => [r.key, r]));
      assert.equal(takvim[`kdv2:${EKIM}`]?.tutar, tevkifat + 2_000, "takvimin Ekim KDV-2 satırı");
      assert.equal(takvim[`kdv2:${EKIM}`]?.gun.tarih, "2026-11-25");
      assert.equal(takvim[`kdv2:${EKIM}`]?.href, "/panel/hatirlaticilar?yeni=kdv2", "KDV-2 kendi şablonuyla eklenir");
      assert.ok(takvim["kdv2:2026-11"], "Kasım'ın KDV-2 satırı yok (Meta reklamı sürüyor)");
      assert.ok(!KENYA_IZ.test(JSON.stringify(e)) && !/Nairobi/.test(JSON.stringify(e)), "Nairobi ekranda");
    } finally {
      for (const { id } of eklenen) await o.db.delete(s.fixedExpenses).where(eq(s.fixedExpenses.id, id));
    }
  });

  test("takvimde KDV-2 yalnız tevkifatlı alışı ya da yurt dışı hizmeti olan ayda; öbür satırlar ve kartlar aynı", async () => {
    const kdv2 = (e: VergiEkrani) => e.takvim.satirlar.filter((r) => r.tur === "kdv2").map((r) => [r.key, r.tutar]);
    const kdv2Siz = (e: VergiEkrani) => JSON.stringify({ kartlar: e.kartlar, satirlar: e.takvim.satirlar.filter((r) => r.tur !== "kdv2") });
    const karSiz = (e: VergiEkrani) => e.kartlar.filter((k) => k.key !== "kar");
    const once = await ekran();
    const tevkifat = satir(kart(once, "kdv"), "KDV-2 (tevkifat)");
    assert.ok(tevkifat !== null && tevkifat > 0, "Ekim'in tevkifatı yok");
    const { loadModel } = await import("../src/server/data/dataset");
    const { purchaseWithheld } = await import("../src/lib/kdv");
    const kasim = (await loadModel({ scope: ALL_BRANCHES })).invoicesByMonth.get("2026-11") ?? [];
    assert.equal(sumKurus(kasim.map(purchaseWithheld)), 0, "başlangıç verisinde Kasım'da tevkifatlı fatura var");
    // Ekim'de tevkifat var, Kasım'da yok: yalnız Ekim'in satırı (önceden Kasım'ın tutarsız satırı da çıkardı)
    assert.deepEqual(kdv2(once), [[`kdv2:${EKIM}`, tevkifat]]);

    const ekle = async (values: (typeof s.fixedExpenses.$inferInsert)[], fn: (e: VergiEkrani) => void) => {
      const eklenen = await o.db.insert(s.fixedExpenses).values(values).returning({ id: s.fixedExpenses.id });
      try {
        fn(await ekran());
      } finally {
        for (const { id } of eklenen) await o.db.delete(s.fixedExpenses).where(eq(s.fixedExpenses.id, id));
      }
    };
    const meta = { name: "Vergi testi Meta reklamı", section: "genel", period: "aylik", amount: 10_000, taxWithholding: "internet_reklam_yurtdisi", branchId: null } as const;
    // Karşılaştırma için aynı gider yurt içine ödenirken: Kasım'ın KDV-2 satırı yok. Yeni gider Kasım'ın kârını (kâr kartı)
    // düşürür; öbür kartlar geçen ayın ve biten çeyreğindir, değişmez
    let yurtIci = "";
    await ekle([{ ...meta, taxWithholding: null, startMonth: "2026-11" }], (e) => {
      assert.deepEqual(kdv2(e), [[`kdv2:${EKIM}`, tevkifat]], "yurt içine ödenen gider KDV-2 satırı açtı");
      assert.deepEqual(karSiz(e), karSiz(once), "Kasım'ın gideri kâr kartından başka kartı değiştirdi");
      yurtIci = kdv2Siz(e);
    });
    // Kasım'da başlayan yurt dışı hizmet: Kasım'ın satırı (tutarsız; ay bitmedi), Ekim'inki değişmez; kartlar ve öbür
    // satırlar aynı tutarda yurt içi giderli ekranla bayt bayt aynı
    await ekle([{ ...meta, startMonth: "2026-11" }], (e) => {
      assert.deepEqual(kdv2(e), [
        [`kdv2:${EKIM}`, tevkifat],
        ["kdv2:2026-11", null],
      ]);
      assert.equal(kdv2Siz(e), yurtIci, "KDV-2 dışında ekran değişti");
    });
    // Ekim'de biten yurt dışı hizmet Kasım'a satır açmaz; Nairobi'nin Kasım'daki yurt dışı hizmeti de açmaz
    await ekle(
      [
        { ...meta, startMonth: "2026-09", endMonth: EKIM },
        { ...meta, name: "Nairobi yurt dışı hizmeti", taxWithholding: "yurt_disi_hizmet", startMonth: "2026-11", branchId: KENYA.id },
      ],
      (e) => assert.deepEqual(kdv2(e), [[`kdv2:${EKIM}`, tevkifat + 2_000]]),
    );
    // Kasım'a kaydedilmiş tevkifatlı fatura Kasım'ın satırını açar; tevkifatsız aynı fatura açmaz, ekranın kalanı ikisinde
    // bayt bayt aynı (yalnız ödenecek tutar farklı)
    const faturayla = async (payable: number, fn: (e: VergiEkrani) => void) => {
      const [{ id }] = await o.db
        .insert(s.invoices)
        .values({ date: "2026-11-10", supplier: "Vergi Testi Kasım", category: "Hammadde & İçecek", amount: 10_000, vat: 2_000, payable, branchId: null, description: "Kasım faturası" })
        .returning({ id: s.invoices.id });
      try {
        fn(await ekran());
      } finally {
        await o.db.delete(s.invoices).where(eq(s.invoices.id, id));
      }
    };
    let tevkifatsiz = "";
    await faturayla(12_000, (e) => {
      assert.deepEqual(kdv2(e), [[`kdv2:${EKIM}`, tevkifat]], "tevkifatsız fatura KDV-2 satırı açtı");
      tevkifatsiz = kdv2Siz(e);
    });
    await faturayla(11_000, (e) => {
      assert.deepEqual(kdv2(e), [
        [`kdv2:${EKIM}`, tevkifat],
        ["kdv2:2026-11", null],
      ]);
      assert.deepEqual(karSiz(e), karSiz(once), "Kasım'ın faturası geçen ayın kartlarını değiştirdi");
      assert.equal(kdv2Siz(e), tevkifatsiz, "KDV-2 dışında ekran değişti");
    });
  });
});
