// Sabit giderler, Aylık harcamalar, Zayi & ikram ve Kayıp önleme yabancı para birimli şubede (P10b; docs/PARA-BICIMI.md ›
// P10b, src/lib/yabanci-rapor.ts), gerçek Postgres'te. Para altınının kurulumuna (tests/helpers/para-altin-db.ts, "verili":
// Nairobi KES perakende, işaretli 777.777 KES verisiyle) para birimi KES olan bir kafe (Mombasa), onun sabit gideri,
// harcaması ve zayisi eklenir:
// - sayfalar: Kenya seçiliyken dört ekranın kapısı açık (Nairobi'de Zayi tipçe kapalı), sunucu çizimi tutarı şilinle yazar,
//   "₺" ya da " TL" yazmaz; Türkiye'nin ve işletme genelinin içeriği (maaşlar, stopaj, başabaş, faturalar, işletme geneli
//   kalemler, Türk lirası reçeteli maliyet) çizilmez, yerine not gelir; "para" ekranlarına bağlantı yok. Tuzla seçiliyken aynı
//   sayfalar Türkiye görünümünü çizer;
// - eylemler: tutar kaydın şubesinin para biriminde (seçimle aynı), kuruşsuz para biriminde küsurat yok; işletme geneli, stopaj
//   ve Türkiye'ye özgü alanlar yabancı şubede yazılmaz; istemcinin verdiği kimliğin şubesi denetlenir (Tuzla Kenya kaydına
//   lira, Kenya Tuzla kaydına şilin yazamaz); zayi isteği Onaylar kapalıyken reddedilir; Gelir-gider'in elle hücresi yabancı
//   şubenin sabit giderine hiçbir kapsamda yazılmaz.
//
// YABANCI_KAYIT_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi
// geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/yabanci-kayit-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { and, eq } from "drizzle-orm";
import type { ReactElement, ReactNode } from "react";

import { ALL_BRANCHES, EXPENSE_SHARED } from "../src/lib/branches";
import { PARA_KAPALI_BASLIK, paraKapaliHatasiMetni } from "../src/lib/ekran-para";
import { KESIRSIZ_TUTAR } from "../src/lib/para";
import {
  BASKA_PARA_KAYDI,
  YABANCI_GIDER_ALANI,
  YABANCI_ISLETME_GENELI,
  YABANCI_PNL_HUCRESI,
  YABANCI_SABIT_HUCRESI,
  yabanciKayitNotu,
  type YabanciKayitEkrani,
} from "../src/lib/yabanci-rapor";
import * as s from "../src/server/db/schema";

import { girisYap, KENYA, kur, type Ortam } from "./helpers/para-altin-db";
import { ciz, istemciKancalari, metin } from "./helpers/sunucu-cizimi";

const SERVER_URL = process.env.YABANCI_KAYIT_TEST_DATABASE_URL;
const DB_NAME = `laffogato_yabanci_kayit_${process.pid}`;

/** Kenya kafesi: para birimi KES, kafe (Zayi & ikram tipte açık) */
const MOMBASA = { id: "mombasa", name: "Mombasa", kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, sortOrder: 6, country: "KE", currency: "KES", businessType: "kafe" as const, locale: "en" as const, features: [] as string[] };
/** Nairobi'nin işaretli tutarı şilinle */
const KES_IZ = /777\.777\s+KES/;
/** Mombasa'nın kirası şilinle */
const KIRA_IZ = /52\.600\s+KES/;
const TL_IZI = /₺|\bTL\b/;
/** Kenya'da çizilmeyen "para" ekranları (bağlantısı da yok) */
const PARA_EKRANLARI = ["/panel/personel", "/panel/hatirlaticilar", "/panel/faturalar", "/panel/tedarikciler", "/panel/tutarlilik", "/panel/ayarlar", "/panel/raporlar/iscilik", "/panel/raporlar/kacak"];

/** Ret metni: eylemin `{ ok: false, error }` yanıtı */
function ret(x: { ok: boolean; error?: string }, beklenen: string, ne: string) {
  assert.equal(x.ok, false, `${ne}: reddedilmedi`);
  assert.equal(x.error, beklenen, ne);
}
function tamam(x: { ok: boolean; error?: string }, ne: string) {
  assert.equal(x.ok, true, `${ne}: ${x.error ?? ""}`);
}

describe("Sabit giderler, Aylık harcamalar, Zayi & ikram ve Kayıp önleme yabancı para birimli şubede (P10b), veritabanında", { skip: !SERVER_URL && "YABANCI_KAYIT_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  type Sayfa = (p: { searchParams: Promise<Record<string, string>> }) => unknown;
  const sayfalar: Record<"giderler" | "harcamalar" | "zayi" | "kayip", Sayfa> = {} as never;
  /** Kurulumda yazılan kayıtlar */
  const k = { kira: 0, tuzlaKira: 0, gider: 0, nairobiGider: 0, zayi: 0, nairobiYatirim: 0, kategori: 0, urun: 0, personel: 0 };

  before(async () => {
    o = await kur(SERVER_URL!, DB_NAME, "verili");
    await o.db.insert(s.branches).values(MOMBASA);
    const [cat] = await o.db.select({ id: s.expenseCategories.id }).from(s.expenseCategories).orderBy(s.expenseCategories.id).limit(1);
    const [urun] = await o.db.select({ id: s.products.id }).from(s.products).orderBy(s.products.id).limit(1);
    k.kategori = cat.id;
    k.urun = urun.id;
    // Mombasa'nın kendi sabit gideri (kira, şilin), harcaması ve zayisi; Tuzla'nın kirası (Türk lirası)
    [{ id: k.kira }] = await o.db
      .insert(s.fixedExpenses)
      .values({ name: "Mombasa kira", section: "kira", period: "aylik", amount: 52_600, branchId: MOMBASA.id })
      .returning({ id: s.fixedExpenses.id });
    [{ id: k.tuzlaKira }] = await o.db
      .insert(s.fixedExpenses)
      .values({ name: "Tuzla depo kirası", section: "kira", period: "aylik", amount: 12_345.5, branchId: "tuzla" })
      .returning({ id: s.fixedExpenses.id });
    [{ id: k.gider }] = await o.db
      .insert(s.expenseEntries)
      .values({ date: o.seed.d1, categoryId: cat.id, amount: 3_300, description: "Mombasa süt", branchId: MOMBASA.id })
      .returning({ id: s.expenseEntries.id });
    [{ id: k.nairobiGider }] = await o.db.select({ id: s.expenseEntries.id }).from(s.expenseEntries).where(eq(s.expenseEntries.branchId, KENYA.id)).limit(1);
    [{ id: k.zayi }] = await o.db
      .insert(s.wasteEntries)
      .values({ date: o.seed.d1, branchId: MOMBASA.id, kind: "zayi", productId: urun.id, name: "Mombasa Latte", qty: 3, unit: "adet", reason: "Döküldü", createdByName: "Mombasa Kasa" })
      .returning({ id: s.wasteEntries.id });
    [{ id: k.nairobiYatirim }] = await o.db.select({ id: s.investments.id }).from(s.investments).where(eq(s.investments.branchId, KENYA.id)).limit(1);
    [{ id: k.personel }] = await o.db
      .insert(s.users)
      .values({ name: "Mombasa Personel", email: "mombasa@ornek.com", role: "staff", branchId: MOMBASA.id, passwordHash: "x" })
      .returning({ id: s.users.id });
    istemciKancalari("/panel/giderler");
    sayfalar.giderler = (await import("../src/app/panel/giderler/page")).default as never;
    sayfalar.harcamalar = (await import("../src/app/panel/harcamalar/page")).default as never;
    sayfalar.zayi = (await import("../src/app/panel/zayi/page")).default as never;
    sayfalar.kayip = (await import("../src/app/panel/raporlar/kayip/page")).default as never;
  });

  after(async () => {
    await o?.kapat();
  });

  /** Sayfanın sunucu çizimi: Suspense'in içindeki içerik (yükleniyor görünümü değil) */
  const sayfa = async (ad: keyof typeof sayfalar, sp: Record<string, string> = {}) => {
    const dis = sayfalar[ad]({ searchParams: Promise.resolve(sp) }) as ReactElement<{ children: ReactNode }>;
    const html = await ciz(dis.props.children);
    if (process.env.YABANCI_KAYIT_DOK) console.log(`---- ${ad}\n${metin(html).replace(/\s+/g, " ")}`);
    return html;
  };
  /** Kenya'da çizilmeyen "para" ekranlarına bağlantı yok (`haric`: o şubede açık olan, ör. mağazada Kaçak raporu, PN13) */
  const baglantiYok = (html: string, ne: string, haric: readonly string[] = []) => {
    // Alt yol ayrı ekrandır (Personel belgeleri parasız, açık): adres tam ya da sorgu / çapayla biter
    for (const href of PARA_EKRANLARI.filter((h) => !haric.includes(h))) for (const son of ['"', "?", "#"]) assert.ok(!html.includes(`href="${href}${son}`), `${ne}: ${href} bağlantısı yok`);
  };
  /** Notun dışındaki metin (not, düşenleri adıyla sayar: "Maaşlar", "kira stopajı", "başabaş") */
  const notDisi = (yazi: string, ekran: YabanciKayitEkrani, magaza = false) => {
    const n = yabanciKayitNotu(ekran, "Kenya şubesinde", "KES", "tr", magaza);
    assert.ok(yazi.includes(n.title) && yazi.includes(n.text), `${ekran}: not çizilir`);
    return yazi.replace(n.title, "").replace(n.text, "");
  };

  // ---------------------------------------------------------------- Kapılar

  test("kapılar: Mombasa'da dört ekran açık; Nairobi'de Zayi tipçe kapalı; Şube karşılaştırma, İşçilik ve Kaçak para biriminde kapalı (Kaçak mağazada açık)", async () => {
    const { tipKapisi } = await import("../src/components/panel/tip-kapisi");
    const ekran = await import("../src/server/ekran-tipi");
    await girisYap(o, o.users.admin, MOMBASA.id);
    for (const yol of ["/panel/giderler", "/panel/harcamalar", "/panel/zayi", "/panel/raporlar/kayip", "/panel/onaylar", "/panel/kasa/teslim"]) {
      assert.equal(await tipKapisi(yol, { admin: true }), null, `${yol}: sayfa kapısı açık`);
      assert.equal(await ekran.ekranKapaliHatasi(yol), null, `${yol}: eylem kapısı para birimince reddetmez`);
    }
    for (const yol of ["/panel/raporlar", "/panel/raporlar/iscilik", "/panel/raporlar/kacak", "/panel/personel", "/panel/faturalar"]) {
      assert.notEqual(await tipKapisi(yol, { admin: true }), null, `${yol}: kapalı`);
    }
    await girisYap(o, o.users.admin, KENYA.id);
    // Kaçak raporu mağazada hazır (PN13): Nairobi'de açık
    for (const yol of ["/panel/giderler", "/panel/harcamalar", "/panel/raporlar/kayip", "/panel/raporlar/kacak"]) assert.equal(await tipKapisi(yol, { admin: true }), null, `${yol}: Nairobi'de açık`);
    assert.notEqual(await tipKapisi("/panel/zayi", { admin: true }), null, "Zayi perakendede tipçe kapalı (KP-49)");
  });

  // ---------------------------------------------------------------- Sayfalar

  test("Sabit giderler (Mombasa): kendi kirası şilinle; maaşlar, stopaj, başabaş, Tuzla'nın ve işletme genelinin kalemleri yok", async () => {
    await girisYap(o, o.users.admin, MOMBASA.id);
    const html = await sayfa("giderler");
    const yazi = metin(html);
    const govde = notDisi(yazi, "giderler");
    assert.match(govde, /Mombasa kira/);
    assert.match(govde, KIRA_IZ, "kira şilinle");
    assert.doesNotMatch(yazi, TL_IZI, "Türk lirası işareti yok");
    // Türkiye'nin içeriği: maaş satırı (bordro), stopaj, başabaş, KDV hariç; işletme geneli ve öteki şubelerin kalemleri
    for (const x of ["Tuzla depo kirası", "TZMARK", "Nairobi yatırımı", "başabaş", "stopaj", "KDV hariç", "Maaşlar", "maaş + SGK", "İşletme geneli", "işletme geneli"]) {
      assert.ok(!govde.includes(x), `${x} çizilmez`);
    }
    baglantiYok(html, "Sabit giderler");
  });

  test("Sabit giderler (Nairobi): yatırımı ve harcama bağlantısı şilinle; başka şubenin kalemi yok", async () => {
    await girisYap(o, o.users.admin, KENYA.id);
    const yazi = metin(await sayfa("giderler"));
    assert.match(yazi, /Nairobi yatırımı/);
    assert.match(yazi, KES_IZ, "yatırım şilinle");
    assert.doesNotMatch(yazi, TL_IZI);
    for (const x of ["Mombasa kira", "Tuzla depo kirası"]) assert.ok(!yazi.includes(x), `${x} çizilmez`);
  });

  test("Aylık harcamalar (Nairobi): kendi harcaması şilinle; faturalar ve işletme geneli yok", async () => {
    await girisYap(o, o.users.admin, KENYA.id);
    const html = await sayfa("harcamalar", { ay: o.ay });
    const yazi = metin(html);
    const govde = notDisi(yazi, "harcamalar");
    assert.match(govde, /Nairobi gideri/);
    assert.match(govde, KES_IZ, "harcama şilinle");
    assert.doesNotMatch(yazi, TL_IZI);
    // Faturalar ve işletme geneli (Türk lirası), öteki şubenin kaydı (Mombasa; Nairobi seçili)
    for (const x of ["Faturadan", "Fatura dışı", "Mombasa süt", "İşletme geneli", "işletme geneli", "KDV hariç"]) assert.ok(!govde.includes(x), `${x} çizilmez`);
    // Formun şube seçeneği: aynı para birimli şubeler, işletme geneli yok
    assert.match(govde.replace(/\s+/g, " "), /Şube Nairobi Mombasa Ekle/);
    baglantiYok(html, "Aylık harcamalar");
  });

  test("Zayi & ikram (Mombasa): kayıt adetle, malzeme maliyeti ve Türkiye'ye bağlantı yok", async () => {
    await girisYap(o, o.users.admin, MOMBASA.id);
    const html = await sayfa("zayi", { ay: o.ay, gun: o.seed.d1 });
    const yazi = metin(html);
    const govde = notDisi(yazi, "zayi");
    assert.match(govde, /Mombasa Latte/);
    assert.doesNotMatch(yazi, TL_IZI);
    for (const x of ["malzeme maliyeti", "İkramın menü değeri", "Stok farkındaki payı", "KDV hariç"]) assert.ok(!govde.includes(x), `${x} çizilmez`);
    baglantiYok(html, "Zayi & ikram");
  });

  test("Kayıp önleme (Nairobi): kasa farkı şilinle; zayinin maliyeti ve payı yok, kayıt sayısı var", async () => {
    await girisYap(o, o.users.admin, KENYA.id);
    const html = await sayfa("kayip", { ay: o.ay });
    const yazi = metin(html);
    // Nairobi mağazadır: not ve kart mağazanın sözüyle (docs/DIL.md › Mağazanın sözü)
    const govde = notDisi(yazi, "kayip", true);
    assert.match(govde, /İkram ve hasarlı ürün · kaydı girene göre/);
    assert.doesNotMatch(govde, /zayi/i);
    assert.doesNotMatch(yazi, TL_IZI);
    assert.ok(!govde.includes("Şubedeki payı"), "pay sütunu yok");
    assert.ok(!govde.includes("KDV hariç"), "KDV hariç maliyet yok");
    baglantiYok(html, "Kayıp önleme", ["/panel/raporlar/kacak"]);
    // Sekme satırı: Şube karşılaştırma ve İşçilik "para"; Kaçak raporu mağazada hazır (PN13): Nairobi'de Kaçak raporu ve
    // Kayıp önleme sekmeleri
    assert.ok(!html.includes('href="/panel/raporlar"'), "Şube karşılaştırma sekmesi yok");
    assert.ok(html.includes('href="/panel/raporlar/kacak"'), "Kaçak raporu sekmesi var (mağazada hazır)");
  });

  test("Tuzla: aynı sayfalar Türkiye görünümünü çizer (₺ ile, not yok, KES yok)", async () => {
    await girisYap(o, o.users.admin, "tuzla");
    const g = metin(await sayfa("giderler"));
    assert.match(g, /Tuzla depo kirası/);
    assert.match(g, /₺/);
    assert.doesNotMatch(g, /\bKES\b|Mombasa kira|yalnız şubenin kendi/);
    const h = metin(await sayfa("harcamalar", { ay: o.ay }));
    assert.match(h, /₺/);
    assert.doesNotMatch(h, /\bKES\b|777\.777|yalnız şubenin kendi/);
    const kp = metin(await sayfa("kayip", { ay: o.ay }));
    assert.match(kp, /Şubedeki payı|Bu dönemde panelde zayi ya da ikram kaydı yok/);
    assert.doesNotMatch(kp, /\bKES\b|henüz hesaplanmıyor/);
  });

  // ---------------------------------------------------------------- Eylemler

  test("saveFixedExpense: kalem seçimin para biriminde; KES küsuratsız; işletme geneli ve Türkiye'ye özgü alanlar yabancı şubede yok", async () => {
    const costs = await import("../src/server/actions/costs");
    const kalem = { id: null, name: "Mombasa internet", section: "faturalar" as const, period: "aylik" as const, note: "" };
    await girisYap(o, o.users.admin, MOMBASA.id);
    ret(await costs.saveFixedExpense({ ...kalem, amount: 4_500.5, branchId: MOMBASA.id }), KESIRSIZ_TUTAR, "küsurat");
    ret(await costs.saveFixedExpense({ ...kalem, amount: 4_500, branchId: EXPENSE_SHARED }), YABANCI_ISLETME_GENELI, "işletme geneli");
    ret(await costs.saveFixedExpense({ ...kalem, amount: 4_500, branchId: "tuzla" }), BASKA_PARA_KAYDI, "Tuzla'ya şilin");
    ret(await costs.saveFixedExpense({ ...kalem, amount: 4_500, branchId: MOMBASA.id, vatRate: 0.2 }), YABANCI_GIDER_ALANI, "KDV");
    ret(await costs.saveFixedExpense({ ...kalem, amount: 4_500, branchId: MOMBASA.id, taxWithholding: "serbest_meslek" }), YABANCI_GIDER_ALANI, "stopaj");
    // Kira stopajı kalemi işareti (DP7) Türkiye'nin vergisi: yabancı şubede işaretlenmez; grup seçimi serbest
    ret(await costs.saveFixedExpense({ ...kalem, amount: 4_500, branchId: MOMBASA.id, rentStopajItem: true }), YABANCI_GIDER_ALANI, "kira stopajı kalemi");
    ret(await costs.saveFixedExpense({ id: k.kira, name: "Mombasa kira", section: "kira", period: "aylik", amount: 52_600, note: "", landlordType: "sahis" }), YABANCI_GIDER_ALANI, "ev sahibi");
    ret(await costs.saveFixedExpense({ id: k.kira, name: "Mombasa kira", section: "kira", period: "aylik", amount: 52_600, note: "", officialAmount: 40_000 }), YABANCI_GIDER_ALANI, "resmi kira");
    ret(await costs.saveFixedExpense({ id: k.tuzlaKira, name: "Tuzla depo kirası", section: "kira", period: "aylik", amount: 1_000, note: "" }), BASKA_PARA_KAYDI, "Tuzla'nın kalemi");
    const yeni = await costs.saveFixedExpense({ ...kalem, amount: 4_500, branchId: MOMBASA.id });
    tamam(yeni, "Mombasa'ya tam şilin");
    const [satir] = await o.db.select().from(s.fixedExpenses).where(eq(s.fixedExpenses.name, "Mombasa internet"));
    assert.equal(satir.branchId, MOMBASA.id);
    assert.equal(satir.amount, 4_500);
    assert.equal(satir.vatRate, null, "KDV yazılmadı");
    assert.equal(satir.rentStopajItem, null, "kira stopajı işareti yazılmadı");
    // Kira düzeltmesi: bütün aylar, şilin
    tamam(await costs.saveFixedExpense({ id: k.kira, name: "Mombasa kira", section: "kira", period: "aylik", amount: 52_600, note: "", effectiveFrom: "all" }), "kira düzeltmesi");

    // Tuzla ve "Tümü" seçiliyken Kenya'nın kalemine lira yazılmaz; Tuzla'nın kalemi kuruşlu
    for (const secim of ["tuzla", ALL_BRANCHES]) {
      await girisYap(o, o.users.admin, secim);
      ret(await costs.saveFixedExpense({ id: k.kira, name: "Mombasa kira", section: "kira", period: "aylik", amount: 60_000, note: "", effectiveFrom: "all" }), BASKA_PARA_KAYDI, `${secim}: Kenya'nın kalemi`);
      ret(await costs.saveFixedExpense({ ...kalem, amount: 4_500, branchId: MOMBASA.id }), BASKA_PARA_KAYDI, `${secim}: Kenya'ya yeni kalem`);
      ret(await costs.saveFixedExpense({ id: k.tuzlaKira, name: "Tuzla depo kirası", section: "kira", period: "aylik", amount: 1_000, note: "", branchId: MOMBASA.id }), BASKA_PARA_KAYDI, `${secim}: Kenya'ya taşıma`);
    }
    await girisYap(o, o.users.admin, "tuzla");
    tamam(await costs.saveFixedExpense({ id: k.tuzlaKira, name: "Tuzla depo kirası", section: "kira", period: "aylik", amount: 12_345.5, note: "", effectiveFrom: "all" }), "Tuzla kuruşlu");
    const [kira] = await o.db.select().from(s.fixedExpenses).where(eq(s.fixedExpenses.id, k.kira));
    assert.equal(kira.amount, 52_600, "Kenya'nın kirası değişmedi");
  });

  test("deleteFixedExpenseVersion ve saveInvestment: kaydın şubesi seçimin para biriminde; KES küsuratsız; işletme geneli yatırım yabancı şubede yok", async () => {
    const costs = await import("../src/server/actions/costs");
    const [v] = await o.db.insert(s.fixedExpenseVersions).values({ fixedExpenseId: k.kira, fromMonth: o.ay, amount: 55_000, period: "aylik" }).returning({ id: s.fixedExpenseVersions.id });
    await girisYap(o, o.users.admin, "tuzla");
    ret(await costs.deleteFixedExpenseVersion(v.id), BASKA_PARA_KAYDI, "Tuzla'dan Kenya'nın değişikliği");
    await girisYap(o, o.users.admin, MOMBASA.id);
    tamam(await costs.deleteFixedExpenseVersion(v.id), "Mombasa'dan kendi değişikliği");

    const yatirim = { id: null, name: "Mombasa kahve makinesi", date: o.seed.d1, note: "" };
    ret(await costs.saveInvestment({ ...yatirim, amount: 250_000.5, branchId: MOMBASA.id }), KESIRSIZ_TUTAR, "küsurat");
    ret(await costs.saveInvestment({ ...yatirim, amount: 250_000, branchId: EXPENSE_SHARED }), YABANCI_ISLETME_GENELI, "işletme geneli");
    ret(await costs.saveInvestment({ ...yatirim, amount: 250_000, branchId: "tuzla" }), BASKA_PARA_KAYDI, "Tuzla'ya şilin");
    tamam(await costs.saveInvestment({ ...yatirim, amount: 250_000, branchId: MOMBASA.id }), "tam şilin");
    // Tuzla seçiliyken Nairobi'nin yatırımına lira yazılmaz
    await girisYap(o, o.users.admin, "tuzla");
    ret(await costs.saveInvestment({ id: k.nairobiYatirim, name: "Nairobi yatırımı", amount: 1, date: o.seed.d1, note: "" }), BASKA_PARA_KAYDI, "Tuzla'dan Nairobi'nin yatırımı");
    ret(await costs.saveInvestment({ ...yatirim, amount: 1, branchId: KENYA.id }), BASKA_PARA_KAYDI, "Tuzla'dan Nairobi'ye yeni yatırım");
  });

  test("Aylık harcamalar'ın eylemleri: kaydın şubesi denetlenir, KES küsuratsız, işletme geneli yabancı şubede yok", async () => {
    const ex = await import("../src/server/actions/expenses");
    const kayit = { date: o.seed.d1, categoryId: k.kategori, description: "", paymentMethod: null, note: "" };
    const tutar = async (id: number) => (await o.db.select({ amount: s.expenseEntries.amount }).from(s.expenseEntries).where(eq(s.expenseEntries.id, id)))[0]?.amount;

    await girisYap(o, o.users.admin, MOMBASA.id);
    ret(await ex.saveExpenseEntry({ ...kayit, id: null, amount: 120.5, branchId: MOMBASA.id }), KESIRSIZ_TUTAR, "küsurat");
    ret(await ex.saveExpenseEntry({ ...kayit, id: null, amount: 120, branchId: EXPENSE_SHARED }), YABANCI_ISLETME_GENELI, "işletme geneli");
    ret(await ex.saveExpenseEntry({ ...kayit, id: null, amount: 120, branchId: "tuzla" }), BASKA_PARA_KAYDI, "Tuzla'ya şilin");
    ret(await ex.saveExpenseEntry({ ...kayit, id: k.gider, amount: 3_300.5 }), KESIRSIZ_TUTAR, "düzeltmede küsurat");
    ret(await ex.saveExpenseEntry({ ...kayit, id: k.gider, amount: 3_300, branchId: "tuzla" }), BASKA_PARA_KAYDI, "Tuzla'ya taşıma");
    tamam(await ex.saveExpenseEntry({ ...kayit, id: null, amount: 120, branchId: MOMBASA.id }), "Mombasa'ya tam şilin");
    tamam(await ex.saveExpenseEntry({ ...kayit, id: k.gider, amount: 3_400 }), "düzeltme");
    assert.equal(await tutar(k.gider), 3_400);
    // Mombasa'dan Nairobi'ye (aynı para birimi) taşıma serbest; geri
    tamam(await ex.saveExpenseEntry({ ...kayit, id: k.gider, amount: 3_400, branchId: KENYA.id }), "aynı para birimli şubeye taşıma");
    tamam(await ex.saveExpenseEntry({ ...kayit, id: k.gider, amount: 3_400, branchId: MOMBASA.id }), "geri");

    // Tuzla ve "Tümü" seçiliyken Kenya'nın kaydına lira yazılmaz, silinmez
    for (const secim of ["tuzla", ALL_BRANCHES]) {
      await girisYap(o, o.users.admin, secim);
      ret(await ex.saveExpenseEntry({ ...kayit, id: k.nairobiGider, amount: 1 }), BASKA_PARA_KAYDI, `${secim}: Nairobi'nin kaydı`);
      ret(await ex.deleteExpenseEntry(k.nairobiGider), BASKA_PARA_KAYDI, `${secim}: Nairobi'nin kaydını silme`);
      ret(await ex.saveExpenseEntry({ ...kayit, id: null, amount: 1, branchId: KENYA.id }), BASKA_PARA_KAYDI, `${secim}: Nairobi'ye yeni kayıt`);
      ret(await ex.restoreExpenseEntry({ ...kayit, description: null, note: null, amount: 1, branchId: KENYA.id }), BASKA_PARA_KAYDI, `${secim}: Nairobi'ye geri alma`);
    }
    assert.equal(await tutar(k.nairobiGider), 777_777, "Nairobi'nin kaydı değişmedi");

    // Mombasa seçiliyken kendi kaydını siler ve geri alır (şilinle); geri alma küsuratı reddeder
    await girisYap(o, o.users.admin, MOMBASA.id);
    const sil = await ex.deleteExpenseEntry(k.gider);
    tamam(sil, "kendi kaydını silme");
    assert.ok(sil.ok && sil.data, "kopya döner");
    const kopya = sil.data;
    assert.equal(kopya.branchId, MOMBASA.id);
    ret(await ex.restoreExpenseEntry({ ...kopya, amount: 3_400.5 }), KESIRSIZ_TUTAR, "geri almada küsurat");
    // Tuzla seçiliyken Kenya'nın kaydı geri alınmaz
    await girisYap(o, o.users.admin, "tuzla");
    ret(await ex.restoreExpenseEntry(kopya), BASKA_PARA_KAYDI, "Tuzla'dan geri alma");
    await girisYap(o, o.users.admin, MOMBASA.id);
    tamam(await ex.restoreExpenseEntry(kopya), "geri alma");
  });

  test("sabitten aylığa ve kasadan çıkanın faturası: yabancı şubenin kalemi kendi para biriminde; fatura Faturalar'ın kapısıyla", async () => {
    const ex = await import("../src/server/actions/expenses");
    const fat = await import("../src/server/actions/cash-out-invoices");
    // Tuzla ve "Tümü" seçiliyken Kenya'nın sabit gideri aylık harcamaya çevrilmez (lira yazılırdı): kalem o görünümün
    // modelinde yok (dataset.ts fixedInScope)
    const [reklam] = await o.db
      .insert(s.fixedExpenses)
      .values({ name: "Mombasa reklam", section: "genel", period: "yillik", amount: 100_000, branchId: MOMBASA.id })
      .returning({ id: s.fixedExpenses.id });
    const harcamalar = async () => o.db.select().from(s.expenseEntries).where(eq(s.expenseEntries.branchId, MOMBASA.id));
    const once = (await harcamalar()).length;
    for (const secim of ["tuzla", ALL_BRANCHES]) {
      await girisYap(o, o.users.admin, secim);
      ret(await ex.convertFixedToMonthly(reklam.id, o.ay), "Sabit gider bulunamadı", `${secim}: Kenya'nın kalemi`);
    }
    assert.equal((await harcamalar()).length, once, "harcama yazılmadı");
    // Mombasa seçiliyken çevrilir: tahmini tutar (yıllığın aylığı, 8.333,33) tam şiline yuvarlanır
    await girisYap(o, o.users.admin, MOMBASA.id);
    tamam(await ex.convertFixedToMonthly(reklam.id, o.ay), "Mombasa'nın kalemi");
    const yeni = (await harcamalar()).filter((e) => e.date === `${o.ay}-01`);
    assert.deepEqual(
      yeni.map((e) => e.amount),
      [8_333],
      "tahmin tam şilin, Mombasa'nın",
    );
    // Nairobi'nin kasadan çıkan faturalı satırı harcamaya yazılmaz: Faturalar Türk lirasıyla (para birimine bağlı ekran)
    const [cikan] = await o.db.select({ id: s.cashOuts.id }).from(s.cashOuts).where(eq(s.cashOuts.branchId, KENYA.id)).limit(1);
    for (const secim of [KENYA.id, "tuzla", ALL_BRANCHES]) {
      await girisYap(o, o.users.admin, secim);
      const r = await fat.writeCashOutInvoiceExpense({ id: cikan.id, categoryId: k.kategori });
      assert.equal(r.ok, false, `${secim}: yazılmadı`);
      assert.match(r.ok ? "" : (r.error ?? ""), /Faturalar bu şubenin para biriminde henüz kullanılamıyor/, secim);
    }
    assert.equal((await o.db.select().from(s.expenseEntries).where(and(eq(s.expenseEntries.branchId, KENYA.id), eq(s.expenseEntries.cashOutId, cikan.id)))).length, 0);
  });

  test("Zayi: yönetici Mombasa'ya adetle yazar; personelin geç kayıt ve silme isteği Onaylar'a düşer, kartında Türk lirası maliyet yok", async () => {
    const waste = await import("../src/server/actions/waste");
    const istek = await import("../src/server/actions/waste-requests");
    await girisYap(o, o.users.admin, MOMBASA.id);
    tamam(await waste.addWasteEntry({ date: o.seed.d1, kind: "ikram", productId: k.urun, ingredientId: null, qty: 2, reason: "", note: "", clientKey: "mombasa-ikram-1", branchId: MOMBASA.id }), "yönetici kaydı");
    const n = (await o.db.select().from(s.wasteEntries).where(eq(s.wasteEntries.branchId, MOMBASA.id))).length;
    assert.equal(n, 2);
    const istekler = async () => (await o.db.select().from(s.staffRequests)).length;
    const once = await istekler();
    await girisYap(o, k.personel, MOMBASA.id);
    tamam(
      await istek.requestLateWaste({ date: o.seed.d2, kind: "zayi", productId: k.urun, ingredientId: null, qty: 1, reason: "", note: "", message: "Dün yazmayı unuttum", clientKey: "mombasa-gec-1", branchId: MOMBASA.id }),
      "geç kayıt isteği",
    );
    tamam(await istek.requestWasteDelete({ id: k.zayi, message: "Yanlış girildi", clientKey: "mombasa-sil-1" }), "silme isteği");
    assert.equal(await istekler(), once + 2, "iki istek açıldı");
    // Kart: isteğin şubesinin para biriminde; reçete maliyeti ve menü değeri (Türk lirası) yok. Tuzla seçiliyken görünmez
    await girisYap(o, o.users.admin, MOMBASA.id);
    const { loadWasteRequestQueue } = await import("../src/server/data/waste-requests");
    const { loadBranchModelOnce } = await import("../src/server/data/model-once");
    const kartlar = await loadWasteRequestQueue(loadBranchModelOnce, new Date(), MOMBASA.id);
    assert.deepEqual(kartlar.map((c) => [c.kind, c.branchId, c.birim]).sort(), [["zayi-gec", MOMBASA.id, "KES"], ["zayi-sil", MOMBASA.id, "KES"]]);
    const gec = kartlar.find((c) => c.kind === "zayi-gec")!;
    assert.ok(!("cost" in gec) && !("menuValue" in gec && gec.menuValue !== null), JSON.stringify(gec));
    assert.deepEqual((await loadWasteRequestQueue(loadBranchModelOnce, new Date(), "tuzla")).filter((c) => c.branchId === MOMBASA.id), []);
  });

  test("setPnlCell: yabancı şubenin sabit giderinin hücresi hiçbir kapsamda yazılmaz ve silinmez; Tuzla'nın kalemi Tümü'de bugünkü gibi", async () => {
    const pnl = await import("../src/server/actions/pnl");
    const elle = async () => (await o.db.select().from(s.pnlEntries)).length;
    // Eski bir elle hücre (P10b'den önce yazılmış olabilir): silinmez de (lira ile şilin karışmasın; tutarı Sabit giderler'de)
    await o.db.insert(s.pnlEntries).values({ month: o.ay, rowKey: `fixed:${k.kira}`, amount: 1_000 });
    const n = await elle();
    for (const secim of ["tuzla", "marina", ALL_BRANCHES]) {
      await girisYap(o, o.users.admin, secim);
      for (const anahtar of [`fixed:${k.kira}`, `stopaj:${k.kira}`]) {
        ret(await pnl.setPnlCell(o.ay, anahtar, 5_000), YABANCI_SABIT_HUCRESI, `${secim} ${anahtar}: yazma`);
        ret(await pnl.setPnlCell(o.ay, anahtar, null), YABANCI_SABIT_HUCRESI, `${secim} ${anahtar}: silme`);
      }
    }
    // Yabancı şube seçiliyken Gelir-gider zaten salt okunur (P10a)
    await girisYap(o, o.users.admin, MOMBASA.id);
    ret(await pnl.setPnlCell(o.ay, `fixed:${k.kira}`, 5_000), YABANCI_PNL_HUCRESI, "Mombasa: salt okunur");
    assert.equal(await elle(), n, "hücre değişmedi");
    // Tuzla'nın kalemi: Tümü'de bugünkü gibi yazılır ve silinir
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    tamam(await pnl.setPnlCell(o.ay, `fixed:${k.tuzlaKira}`, 12_000), "Tuzla'nın kalemi");
    tamam(await pnl.setPnlCell(o.ay, `fixed:${k.tuzlaKira}`, null), "Tuzla'nın kalemi silinir");
    assert.equal(await elle(), n);
  });

  test("Ödemeler: yabancı şubenin sabit gideri hatırlatıcı olmaz ve Türk lirası hatırlatıcıyla adından eşleşmez", async () => {
    const reminders = await import("../src/server/actions/reminders");
    const { loadFixedForReminders } = await import("../src/server/data/fixed-reminders");
    const { listBranches } = await import("../src/server/branches");
    const hatirlatici = async () => (await o.db.select().from(s.reminders)).length;
    const n = await hatirlatici();
    // Arayüz Kenya'nın kalemini aday göstermez; elle kurulmuş istek her seçimde reddedilir (Ödemeler Türk lirası)
    for (const secim of ["tuzla", ALL_BRANCHES, MOMBASA.id]) {
      await girisYap(o, o.users.admin, secim);
      ret(await reminders.addFixedExpenseReminder(k.kira, `${o.ay}-15`), paraKapaliHatasiMetni("/panel/hatirlaticilar"), `${secim}: Kenya'nın kirası`);
    }
    assert.equal(await hatirlatici(), n, "hatırlatıcı yazılmadı");
    // Nakit planının kayma uyarısı ve izlenen tutar hatırlatıcıyı ada göre eşler: Kenya'nın kalemi listede yok
    const kutuk = await listBranches(o.db);
    for (const secim of ["tuzla", ALL_BRANCHES]) {
      const { all, candidates } = await loadFixedForReminders(o.db, o.ay, secim, undefined, kutuk);
      const idler = all.map((x) => x.id);
      assert.ok(!idler.includes(k.kira), `${secim}: Kenya'nın kirası eşleşmez`);
      assert.ok(idler.includes(k.tuzlaKira), `${secim}: Tuzla'nın kirası eşleşir`);
      assert.ok(!candidates.some((x) => x.id === k.kira), `${secim}: aday değil`);
    }
    // Tuzla'nın kalemi bugünkü gibi
    await girisYap(o, o.users.admin, "tuzla");
    tamam(await reminders.addFixedExpenseReminder(k.tuzlaKira, `${o.ay}-15`), "Tuzla'nın kirası");
    assert.equal(await hatirlatici(), n + 1);
    await o.db.delete(s.reminders).where(eq(s.reminders.title, "Tuzla depo kirası"));
  });

  test("kapalı ekranın kartı yerine (Nairobi'de Zayi): para kapısının başlığı değil, tipin metni", async () => {
    const { tipKapisi } = await import("../src/components/panel/tip-kapisi");
    await girisYap(o, o.users.admin, KENYA.id);
    const kart = await tipKapisi("/panel/zayi", { admin: true });
    assert.ok(kart, "kapalı");
    assert.notEqual(JSON.stringify(kart).includes(PARA_KAPALI_BASLIK), true, "para birimi değil tip kapatır");
  });
});
