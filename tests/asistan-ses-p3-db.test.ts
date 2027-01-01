// Sesten gelen iş gerçek Postgres'te (docs/ASISTAN-SES.md › Sesle iş yapma): ücret işi kartta ve planın adımında açılmaz, kişiye bağlı
// satırlı kart açılmaz; deneme modunda başka şubenin kaydına kart yok, işletme geneli sorulur; tam söylenen iş `hemen`dir ve
// önceki söz onu tetiklemez; sesli soru yazılı hakkı yemez; aylık harcama ve iş ölçümü satırlardan toplanır.
//
// ASISTAN_SES_TEST_DATABASE_URL verilmezse atlanır; kendi geçici veritabanını açar ve siler.
// Çalıştırma: TEST_DATABASE_URL=… npm run test:db -- tests/asistan-ses-p3-db.test.ts

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";

import { KartReddi } from "../src/lib/assistant/ask";
import { onizlemeMetin } from "../src/lib/assistant/onizleme-metin";
import type { IslemYaniti } from "../src/lib/asistan-ses/is-oturumu";
import { soyleMetin } from "../src/lib/asistan-ses/soyle-metin";
import { kartSozu } from "../src/lib/asistan-ses/soylenen";
import { OP_META } from "../src/lib/assistant/op-contract";
import { OP_NAMES, type OpName } from "../src/lib/assistant/op-specs";
import type { OpCard } from "../src/lib/assistant/ops";
import type { AssistantTurn } from "../src/lib/assistant/protocol";
import { redMetin } from "../src/lib/assistant/red-metin";
import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { ALL_BRANCHES } from "../src/lib/branches";
import type { Dil } from "../src/lib/dil";
import { VARSAYILAN_ASISTAN_SES_AYARI } from "../src/server/asistan-ses/bayrak";
import { islemIstegi, type IslemDeps } from "../src/server/asistan-ses/islem";
import { createLimiter } from "../src/server/auth/rate-limit";
import { gorusmeListesi, islemOlc, oturumKaydet, sesAyToplami, sesGorusmesi } from "../src/server/asistan-ses/kayit";
import * as s from "../src/server/db/schema";
import { kartTezgahi } from "./helpers/kart-db";
import { sahteSes } from "./helpers/sahte-ses";

const URL_ = process.env.ASISTAN_SES_TEST_DATABASE_URL;
const NOW = "2027-01-06T09:00:00Z";

describe("sesten gelen iş: veritabanında", { skip: !URL_ && "ASISTAN_SES_TEST_DATABASE_URL yok" }, () => {
  const x = kartTezgahi({ ad: "ses_islem", url: URL_, now: NOW, bosalt: "reminders, asistan_oturumlari, asistan_gorusmeleri, ai_calls", tablolar: async () => ({}) });
  const db = () => x.t.db;
  const plan = () => import("../src/server/assistant-ops/plan");
  const red = onizlemeMetin.tr.red;
  const planlar = async () => (await db().select({ id: s.assistantOps.id }).from(s.assistantOps)).length;

  test("ücret işi sesle açılmaz: tek kartta da planın adımında da", async () => {
    const { planOp, planSteps } = await plan();
    const ucret = OP_NAMES.filter((n) => OP_META[n].moneyPersonal);
    assert.equal(ucret.length, 7);
    for (const n of ucret) {
      await assert.rejects(planOp(x.t.me, n, {}, { scope: "tuzla", kanal: "ses" }), (e: Error) => e instanceof KartReddi && e.message === red.sesUcret, n);
      const adimlar = [{ islem: "hatirlatici_ekle", girdi: JSON.stringify({ baslik: "Çay al", tur: "diger", ilkTarih: "2027-01-08", tekrar: "none" }) }, { islem: n, girdi: "{}" }];
      await assert.rejects(planSteps(x.t.me, { adimlar }, { scope: "tuzla", kanal: "ses" }), (e: Error) => e instanceof KartReddi && e.message === red.sesUcret, `plan: ${n}`);
      // Yazılı asistanda aynı çağrı kanal kilidine takılmaz
      await assert.rejects(planOp(x.t.me, n, {}, { scope: "tuzla" }), (e: Error) => e.message !== red.sesUcret, `yazılı: ${n}`);
    }
    assert.equal(await planlar(), 0);
  });

  const HATIRLATICI = { baslik: "Çay al", tur: "diger", ilkTarih: "2027-01-08", tekrar: "none" } as const;
  const ac = async (girdi: Record<string, unknown>, soz: string[], over: { yalnizSube?: string; scope?: string } = {}) => {
    const { planOp } = await plan();
    const turns: AssistantTurn[] = soz.flatMap((text, i): AssistantTurn[] => (i < soz.length - 1 ? [{ role: "user", text }, { role: "assistant", text: "…" }] : [{ role: "user", text }]));
    return planOp(x.t.me, "hatirlatici_ekle" as OpName, girdi, { scope: "tuzla", kanal: "ses", temiz: true, turns, ...over });
  };

  test("son sözde adıyla istenen iş hemen; aynı istek önceki sözde kalmışsa sorulur", async () => {
    const soz = "8 Ocak için çay al hatırlatıcısı ekle";
    assert.equal((await ac(HATIRLATICI, [soz])).sinif, "hemen");
    assert.equal((await ac(HATIRLATICI, [soz, "bugünkü ciro kaç"])).sinif, "birKez");
  });

  test("kart açılmayınca kişi nedenini kendi dilinde duyar; model için yazılmış hata kişiye gitmez", async () => {
    const { planOp } = await plan();
    const { DOGRUDAN_ARACLAR } = await import("../src/lib/asistan-ses/op-araclari");
    const { retSozu } = await import("../src/lib/asistan-ses/soylenen");
    const neden = async (arac: OpName, girdi: Record<string, unknown>, dil: "tr" | "en") => {
      assert.ok(DOGRUDAN_ARACLAR.includes(arac));
      const e = await planOp(x.t.me, arac, girdi, { scope: "tuzla", kanal: "ses", temiz: true, dil, turns: [{ role: "user", text: "yap" }] }).then(() => assert.fail(`${arac} kart açtı`), (h: unknown) => h);
      assert.ok(e instanceof KartReddi, `${arac}: ${e instanceof Error ? e.message : ""}`);
      return retSozu(e.message, arac, dil);
    };
    await db().insert(s.ingredients).values({ name: "Deneme Şurubu", category: "şurup", unit: "ml", packageSize: 1000, packagePrice: 100 });
    const [hammadde] = await db().select({ name: s.ingredients.name, tahmini: s.ingredients.isEstimate }).from(s.ingredients).where(eq(s.ingredients.name, "Deneme Şurubu"));
    const tahmini = { hammadde: hammadde.name, tahmini: hammadde.tahmini };
    assert.match(await neden("hammadde_tahmini", tahmini, "tr"), /zaten tahmini/);
    assert.match(await neden("hammadde_tahmini", tahmini, "en"), /is already (?:an|not an) estimate; nothing to change/);
    const mal = { hammadde: hammadde.name, miktar: 2, tarih: "2090-01-02" };
    assert.match(await neden("mal_girisi_ekle", mal, "tr"), /Kart açılmadı/);
    assert.match(await neden("mal_girisi_ekle", mal, "en"), /No card was opened/);
    const gecmis = { gider: "Kira", ilkTarih: "2020-01-02" };
    assert.match(await neden("sabit_giderden_hatirlatici", gecmis, "tr"), /geçmişte olamaz/);
    assert.match(await neden("sabit_giderden_hatirlatici", gecmis, "en"), /can’t be in the past/);
  });

  test("deneme modunda başka şubeye kart yok; işletme geneli sorulmadan yazılmaz", async () => {
    const soz = "8 Ocak için çay al hatırlatıcısı ekle";
    const d = { yalnizSube: "tuzla" };
    assert.equal((await ac(HATIRLATICI, [soz], d)).sinif, "hemen");
    const once = await planlar();
    await assert.rejects(ac({ ...HATIRLATICI, sube: "Marina" }, [`Marina'ya ${soz}`], d), (e: Error) => e instanceof KartReddi && e.message === red.denemeSubesi);
    assert.equal(await planlar(), once);
    const genel = await ac({ ...HATIRLATICI, sube: "işletme geneli" }, [`işletme geneli ${soz}`], d);
    assert.equal(genel.sinif, "birKez");
  });

  /** Deneme şubesinin (Tuzla) dışındaki Marina'nın kayıtları; `KAYITLAR`: her işin onlara dokunan girdileri */
  test("deneme modunda: kişinin kendi hatırlatıcısı hemen; şubenin kendi faturası bir kez sorulur, kart nedenini doğru söyler", async () => {
    const { planOp } = await plan();
    const d = { scope: "tuzla", kanal: "ses" as const, temiz: true, yalnizSube: "tuzla" };
    const soz = (text: string): AssistantTurn[] => [{ role: "user", text }];
    const kisisel = await planOp(x.t.me, "hatirlaticim_kaydet" as OpName, { baslik: "Sütçüyü ara", tarih: "2027-01-08", saat: "10:00", tekrar: "yok" }, { ...d, turns: soz("8 ocakta saat 10'da sütçüyü aramayı hatırlat") });
    assert.deepEqual([kisisel.sinif, kisisel.neden], ["hemen", undefined]);
    await db().insert(s.invoices).values({ date: "2027-01-02", supplier: "Kuzey Ambalaj", invoiceNo: "KA-77", category: "Hammadde", amount: 300, payable: 300, unpaid: true, dueDate: "2027-01-10", branchId: "tuzla" });
    const fatura = { tedarikci: "Kuzey Ambalaj", sure: "hafta" };
    const turns = soz("Kuzey Ambalaj faturasının vadesini bir hafta ertele");
    assert.equal((await planOp(x.t.me, "fatura_vadesi_ertele" as OpName, fatura, { ...d, yalnizSube: undefined, turns })).sinif, "hemen");
    const deneme = await planOp(x.t.me, "fatura_vadesi_ertele" as OpName, fatura, { ...d, turns });
    assert.deepEqual([deneme.sinif, deneme.neden], ["birKez", "deneme"]);
    const ortak = await planOp(x.t.me, "hammadde_tahmini" as OpName, { hammadde: "Deneme Şurubu", tahmini: true }, { ...d, turns: soz("Deneme Şurubu'nu tahmini yap") });
    assert.deepEqual([ortak.sinif, ortak.neden], ["birKez", "butunSubeler"]);
  });

  const marina = async () => {
    const d = db();
    const kimden = (ad: string, x: Partial<typeof s.invoices.$inferInsert> = {}) => ({ date: "2027-01-02", dueDate: "2027-01-12", supplier: ad, invoiceNo: "MR-1", category: "sut", amount: 100, payable: 100, unpaid: true, branchId: "marina", ...x });
    const faturalar = await d.insert(s.invoices).values([kimden("Marina Süt"), kimden("Marina Kontrol", { needsReview: true }), kimden("Tuzla Süt", { branchId: "tuzla" })]).returning();
    const h = (title: string) => ({ title, kind: "kira" as const, amount: 900, dueDate: "2027-01-12", anchorDate: "2027-01-12", repeat: "monthly" as const, branchId: "marina" });
    await d.insert(s.reminders).values(h("Marina kirası"));
    await d.insert(s.fixedExpenses).values({ name: "Marina interneti", section: "faturalar", amount: 500, startMonth: "2026-01", branchId: "marina" });
    await d.insert(s.expenseCategories).values({ name: "Market", section: "genel" });
    await d.insert(s.investments).values({ name: "Marina dolabı", amount: 700, date: "2026-12", branchId: "marina" });
    const [ing] = await d.insert(s.ingredients).values({ name: "Yulaf Sütü", category: "Süt", packageDesc: "1 L", packagePrice: 80, packageSize: 1000, unit: "ml", countUnit: "LT", countGroup: "SÜT", sortOrder: 1 }).returning();
    const [kat] = await d.insert(s.categories).values({ name: "Kahveler" }).returning();
    await d.insert(s.products).values({ categoryId: kat.id, name: "Kurabiye", size: "Tek", price: 120 });
    await d.insert(s.branchSettings).values({ branchId: "marina", grp: ASILPOS_GROUP.id, value: { switchDay: "2026-12-22" }, updatedBy: "test" }).onConflictDoNothing();
    await d.insert(s.parasutBillLines).values({ invoiceId: faturalar[0].id, externalId: "kalem-1", productKey: "p:yulaf", productName: "Yulaf 12'li", quantity: 1, netTotal: 1_080, unitPrice: 1_080 });
    await d.insert(s.parasutProductLinks).values({ productKey: "p:yulaf", productName: "Yulaf 12'li", ingredientId: ing.id, factor: 12_000 });
    await d.insert(s.ingredientPriceHolds).values({ ingredientId: ing.id, invoiceId: faturalar[0].id, productKey: "p:yulaf", productName: "Yulaf 12'li", factor: 12_000, quantity: 1, unit: "Adet", netTotal: 1_080, invoiceDate: "2027-01-02", supplier: "Marina Süt", invoiceNo: "MR-1", packagePrice: 1_080, packageSize: 12_000, prevPackagePrice: 80, prevPackageSize: 1_000, prevIsEstimate: false });
    await d.insert(s.cashOuts).values([
      { branchId: "marina", date: "2027-01-04", kind: "harcama", amount: 480, store: "Köşe Yapı", description: "Ampul", docType: "e_arsiv", createdByName: "Ayşe" },
      { branchId: "marina", date: "2027-01-05", kind: "teslim", amount: 300, store: "Marina Süt", description: "ödeme", createdByName: "Ayşe" },
    ]);
    await d.insert(s.suppliers).values([{ key: "marina sut", name: "Marina Süt" }, { key: "yesil bahce", name: "Yeşil Bahçe" }].map((k) => ({ ...k, paymentTermDays: 30, paymentMethod: "havale" as const })));
    await d.insert(s.cashReports).values({ date: "2027-01-05", branchId: "marina", zNo: "1", receipts: 1, zTotal: 100, cash: 100, card: 0, openingCash: 0, countedCash: 100, submittedByName: "Ayşe", emailStatus: "failed" });
    await (await import("../src/server/data/cash-reports")).saveCashSettings({ emailEnabled: true, recipients: ["kasa@ornek.com"] }, "tuzla");
    const [liste] = await d.insert(s.checklistTemplates).values({ name: "Marina açılış", branchId: "marina", opensAt: "08:00", dueAt: "20:00", activeFrom: new Date("2026-12-01T06:00:00Z") }).returning();
    await d.insert(s.checklistItems).values([{ templateId: liste.id, label: "Marina zemini", sortOrder: 1 }, { templateId: liste.id, label: "Marina dolabı", sortOrder: 2 }, { templateId: liste.id, label: "Marina terazisi", sortOrder: 3, active: false }]);
    await d.insert(s.karaokeSessions).values({ source: "panel", date: "2027-01-06", startsAt: new Date("2027-01-06T08:00:00Z"), endsAt: new Date("2027-01-06T10:00:00Z"), customerName: "Deniz" });
  };
  const F = { tedarikci: "Marina Süt" };
  const LISTE = { liste: "Marina açılış" };
  const KAYITLAR: Partial<Record<OpName, Record<string, unknown>[]>> = {
    hatirlatici_ekle: [{ ...HATIRLATICI, sube: "Marina" }],
    hatirlatici_ertele: [{ hatirlatici: "Marina kirası", sure: "hafta" }],
    hatirlatici_duzenle: [{ hatirlatici: "Marina kirası", yeniBaslik: "Kira" }],
    hatirlatici_kapat: [{ hatirlatici: "Marina kirası" }],
    hatirlatici_odendi: [{ hatirlatici: "Marina kirası" }],
    sabit_giderden_hatirlatici: [{ gider: "Marina interneti", ilkTarih: "2027-01-20" }],
    fatura_vadesi_ertele: [{ ...F, sure: "hafta" }],
    fatura_vadesi_ayarla: [{ ...F, vade: "2027-01-20" }],
    fatura_kategorisi: [{ ...F, kategori: "Ambalaj" }],
    fatura_kontrol_edildi: [{ tedarikci: "Marina Kontrol" }],
    fatura_odendi: [{ ...F, durum: "odendi", odemeSekli: "havale" }],
    // Eski şubesi deneme dışı; sonra yeni şubesi deneme dışı
    faturanin_geldigi_sube: [{ ...F, sube: "Tuzla" }, { tedarikci: "Tuzla Süt", sube: "Marina" }],
    fatura_okut: [{ hammadde: "Yulaf Sütü" }],
    tedarikci_borcu_ekle: [{ tedarikci: "Yeşil Bahçe", alimGunu: "2027-01-05", tutar: 90, neAlindi: "nane", gider: "gidere_yaz", kategori: "Market", sube: "Marina" }],
    kasa_satiri_ayri_tut: [{ gun: "2027-01-05" }],
    kasadan_alim_gidere_yaz: [{ gun: "2027-01-04", kategori: "Market" }],
    kasadan_alim_listeden_cikar: [{ gun: "2027-01-04" }],
    kasadan_cikan_ekle: [{ sube: "Marina", tur: "harcama", tutar: 85.5, yer: "Market", belge: "fis", kategori: "Market", harcamalaraYaz: true }],
    harcama_ekle: [{ kategori: "Market", tutar: 60, tarih: "2027-01-06", sube: "Marina" }],
    kasa_epostasini_yeniden_gonder: [{ gun: "2027-01-05", sube: "Marina" }],
    sabit_gider_kaydet: [{ kayit: "Marina interneti", tutar: 600 }, { ad: "Alarm", bolum: "genel", donem: "aylik", tutar: 240, sube: "Marina" }],
    nakit_tahmin_kalemi: [{ kalem: "Marina interneti", katilsin: false }],
    sabit_gider_bitir: [{ kayit: "Marina interneti", ay: "2027-01" }],
    yatirim_kaydi: [{ kayit: "Marina dolabı", tutar: 800 }, { ad: "Vitrin", tutar: 700, tarih: "2027-01", sube: "Marina" }],
    ay_notu: [{ ay: "2027-01", aciklama: "Elektrik kesildi", sube: "Marina" }],
    urun_ac: [{ ad: "Flat White", boy: "Tek", kategori: "Kahveler", fiyat: 140, sube: "Marina" }],
    zayi_ikram_ekle: [{ sube: "Marina", tur: "zayi", urun: "Kurabiye", miktar: 2 }],
    mal_girisi_ekle: [{ sube: "Marina", hammadde: "Yulaf Sütü", miktar: 12 }],
    sayim_miktari: [{ sube: "Marina", hammadde: "Yulaf Sütü", miktar: 12 }],
    kritik_stok_esigi: [{ hammadde: "Yulaf Sütü", esik: 2, sube: "Marina" }],
    kontrol_maddesi_yanitla: [{ madde: "Marina zemini", durum: "tamam", sube: "Marina" }],
    kontrol_listesi_ac: [{ ad: "Kapanış", acilis: "20:00", bitis: "23:00", sube: "Marina" }],
    // Eski şubesi deneme dışı; sonra yeni şubesi deneme dışı
    kontrol_listesi_duzenle: [{ ...LISTE, sube: "Tuzla" }, { ...LISTE, bitis: "19:00" }],
    kontrol_listesi_etkinlik: [{ ...LISTE, etkin: false }],
    kontrol_maddesi_kaydet: [{ ...LISTE, madde: "Marina zemini", zorunlu: false }],
    kontrol_maddesi_tasi: [{ ...LISTE, madde: "Marina zemini", yon: "asagi" }],
    kontrol_maddesi_geri_ekle: [{ ...LISTE, madde: "Marina terazisi" }],
  };

  test("deneme modu: başka şubenin kaydına hiçbir işle kart açılmaz; her iş sayılı", async () => {
    const { planOp } = await plan();
    const { DENEME_SUBESI } = await import("../src/server/assistant-ops/ses-kanali");
    // Karaoke yalnız ana kafede, kişisel hatırlatıcı kişinin kendisinin: başka şubenin kaydı olamaz
    const KAYITSIZ: OpName[] = ["karaoke_sayaci_baslat", "karaoke_uzat", "karaoke_bitir", "hatirlaticim_kaydet", "hatirlaticim_tamamla", "hatirlaticim_ertele"];
    const beklenen = OP_NAMES.filter((n) => !OP_META[n].moneyPersonal && DENEME_SUBESI[n] !== "ortak" && !KAYITSIZ.includes(n));
    assert.deepEqual(Object.keys(KAYITLAR).sort(), [...beklenen].sort());
    await marina();
    const acilan: string[] = [];
    const baska: string[] = [];
    const yanlis: string[] = [];
    process.env.RESEND_API_KEY = "yok"; // kasa raporunun kartı e-posta kuruluysa açılır; istek gitmez
    try {
      for (const n of beklenen) {
        for (const girdi of KAYITLAR[n]!) {
          const ne = `${n} ${JSON.stringify(girdi)}`;
          const ac_ = (scope: string, yalnizSube?: string) => planOp(x.t.me, n, girdi, { scope, kanal: "ses", yalnizSube }).then(() => null, (e: Error) => e);
          // Görüşmenin şubesi seçiliyken: bulunmaz ya da reddedilir. Kaydı bulan kapsamda da reddeden deneme modudur
          if ((await ac_("tuzla", "tuzla")) === null) acilan.push(ne);
          const r = await ac_("marina", "tuzla");
          if (!(r instanceof KartReddi && r.message === red.denemeSubesi)) baska.push(`${ne}: ${r?.message ?? "açıldı"}`);
          // Girdi doğru: deneme modu dışında aynı kart açılır
          const k = await ac_("marina");
          if (k) yanlis.push(`${ne}: ${k.message}`);
        }
      }
    } finally {
      delete process.env.RESEND_API_KEY;
    }
    assert.deepEqual({ yanlis, acilan, baska }, { yanlis: [], acilan: [], baska: [] });

    // Planın adımında da; şubesini söylemeyen önizleme kartı kapatır
    const { planSteps } = await plan();
    const adim = (islem: OpName, girdi: unknown) => ({ islem, girdi: JSON.stringify(girdi) });
    await assert.rejects(planSteps(x.t.me, { adimlar: [adim("hatirlatici_ekle", HATIRLATICI), adim("hatirlatici_odendi", { hatirlatici: "Marina kirası" })] }, { scope: "tuzla", kanal: "ses", yalnizSube: "tuzla" }), (e: Error) => e.message.includes(red.denemeSubesi));
    const { PREVIEWS } = await import("../src/server/assistant-ops/preview");
    const kapi = PREVIEWS.fatura_odendi as unknown as { preview: (...a: unknown[]) => Promise<object> };
    const asil = kapi.preview;
    kapi.preview = async (...a) => ({ ...(await asil.apply(kapi, a)), kayitSubesi: undefined });
    try {
      const odendi = { tedarikci: "Tuzla Süt", durum: "odendi", odemeSekli: "havale" };
      await assert.rejects(planOp(x.t.me, "fatura_odendi", odendi, { scope: "tuzla", kanal: "ses", yalnizSube: "tuzla" }), { message: red.denemeSubesi });
      assert.ok(await planOp(x.t.me, "fatura_odendi", odendi, { scope: "tuzla", kanal: "ses" }), "deneme modu dışında etkilemez");
    } finally {
      kapi.preview = asil;
    }
    assert.ok(await planOp(x.t.me, "fatura_odendi", { tedarikci: "Tuzla Süt", durum: "odendi", odemeSekli: "havale" }, { scope: "tuzla", kanal: "ses", yalnizSube: "tuzla" }), "deneme şubesinin kaydı açılır");
  });

  test("faturanın düğmesi: seçilen metin iki dilde de aynı faturayı bulur", async () => {
    const { planOp } = await plan();
    const { QuestionError } = await import("../src/lib/assistant/ask");
    const fatura = (date: string, invoiceNo: string | null, payable: number) => ({ date, supplier: "Kuzey Süt A.Ş.", invoiceNo, category: "Gıda", amount: payable, payable, unpaid: true, branchId: "tuzla" });
    await db().insert(s.invoices).values([fatura("2027-01-02", "KS-104", 12345.67), fatura("2027-01-03", "KS-105", 80), fatura("2027-01-04", null, 90)]);
    const girdi = { tedarikci: "Kuzey Süt", sure: "hafta" };
    for (const dil of ["tr", "en"] as const) {
      const ac_ = (g: object) => planOp(x.t.me, "fatura_vadesi_ertele", g, { scope: "tuzla", kanal: "ses", dil });
      const soru = await ac_(girdi).then(() => assert.fail("soru bekleniyordu"), (e: unknown) => e as InstanceType<typeof QuestionError>);
      assert.ok(soru instanceof QuestionError);
      assert.equal(soru.question.options.length, 3);
      const adlar = ["KS-104", "KS-105", /2027|Jan/];
      for (const [i, o] of soru.question.options.entries()) {
        const kart = await planOp(x.t.me, "fatura_vadesi_ertele", { ...girdi, faturaNo: o.value }, { scope: "tuzla", kanal: "ses", dil: dil === "tr" ? "en" : "tr" });
        assert.match(JSON.stringify(kart.lines), new RegExp(adlar[i]), o.value);
      }
    }
    await db().delete(s.invoices);
  });

  /** Tarayıcının iş oturumu + gerçek iş ucu + gerçek önizleme: söz söylenir, ajan aracı çağırır; soru gelirse düğmeye dokunulur ve ajan gördüğüyle yeniden çağırır */
  const konus = async (dil: Dil, soz: string, arac: OpName, girdi: Record<string, unknown>, sec?: number, ajan: (gordugu: string) => Record<string, unknown> = () => girdi) => {
    const { planOp } = await plan();
    const subeler = await db().select().from(s.branches);
    const deps = {
      env: { AGENT_TOOL_SECRET: "arac-gizli-degeri-en-az-otuz-iki-karakter-uzun-1", AGENT_SESSION_SECRET: "oturum-imza-anahtari-en-az-otuz-iki-karakter-uzun-2", ELEVENLABS_API_KEY: "sk_sahte", ELEVENLABS_AGENT_ID: "agent_ornek_0001", ELEVENLABS_WEBHOOK_SECRET: "webhook-imza-anahtari-en-az-otuz-iki-karakter-3", ELEVENLABS_PANEL_AGENT_ID: "agent_panel_ornek_0001" },
      ayar: async () => ({ ...VARSAYILAN_ASISTAN_SES_AYARI, enabled: true, mikrofon: true, deneme: false, denemeSubesi: null, roller: ["admin"] }),
      sameOrigin: () => true,
      oturum: async () => ({ id: x.t.me.id }),
      kullanici: async () => ({ id: x.t.me.id, name: "A", role: "admin", active: true, branchId: null, subeKapsami: null, anaIsletme: true }),
      subeler: async () => subeler,
      ekranSubesi: async () => "tuzla",
      gorusme: async () => ({ id: 1, userId: x.t.me.id, sube: "tuzla", createdAt: new Date(NOW) }),
      planla: (_: unknown, a: OpName, g: unknown, c: Parameters<typeof planOp>[3]) => planOp(x.t.me, a, g, c),
      olc: async () => {},
      dil: async () => dil,
      sinir: createLimiter({ limit: 99, windowMs: 1_000 }),
      now: () => Date.parse(NOW),
    } as unknown as IslemDeps;
    const yanitlar: IslemYaniti[] = [];
    const ses = sahteSes({
      dil,
      kartIste: async (g) => {
        const r_ = await islemIstegi(new Request("http://panel/api", { method: "POST", body: JSON.stringify({ is: "kart", oturum: "a".repeat(20), sube: null, ...g }) }), deps);
        assert.equal(r_.status, 200);
        const y = (await r_.json()) as IslemYaniti;
        yanitlar.push(y);
        return y;
      },
      bekle: () => new Promise(() => {}),
    });
    ses.o.yaz(soz);
    const soyle = [(JSON.parse(await ses.o.araclar[arac](girdi)) as { soyle: string }).soyle];
    if (sec !== undefined) {
      const q = ses.sorular.at(-1)!;
      const giden = ses.o.sec(q, q.options[sec].value);
      const gordugu = giden.tur === "secenek" && !giden.gizli ? giden.metin : "";
      soyle.push((JSON.parse(await ses.o.araclar[arac](ajan(gordugu))) as { soyle: string }).soyle);
    }
    return { soyle, son: yanitlar.at(-1)!, ekranda: ses.ekranda };
  };
  const tedarikciAc = async (name: string, key: string) => (await db().insert(s.suppliers).values({ key, name, paymentTermDays: 30, paymentMethod: "havale" }).returning())[0];

  test("faturasız alımın vadesi: ekrandan seçilen gün karta yazılır", async () => {
    const t = await tedarikciAc("Mavi Bahçe", "mavi bahce");
    await db().insert(s.supplierEntries).values({ supplierId: t.id, kind: "borc", date: "2027-01-05", amount: 480, description: "nane", costMode: "fatura", dueDate: "2027-01-20", createdByName: "Ali" });
    for (const [dil, soz] of [["tr", "mavi bahçe vadesi çarşamba olsun"], ["en", "set mavi bahçe due date to wednesday"]] as const) {
      for (const [i, gun] of [[0, "2027-01-06"], [1, "2027-01-13"]] as const) {
        // Ajan gördüğü günü takvimden yazar; göremezse eski günü yineler
        const ajan = (gordugu: string) => ({ tedarikci: "Mavi Bahçe", vade: /\b13\b/.test(gordugu) ? "2027-01-13" : "2027-01-06" });
        const k = await konus(dil, soz, "faturasiz_alim_vadesi", { tedarikci: "Mavi Bahçe", vade: "2027-01-06" }, i, ajan);
        assert.equal(k.son.tur, "kart");
        const vade = (k.son as { kart: OpCard }).kart.lines.find((l) => /vade|due/i.test(l.label))?.to ?? "";
        assert.match(vade, new RegExp(gun === "2027-01-13" ? "13" : "0?6"), `${dil} ${i}: ${vade}`);
      }
    }
  });

  test("tedarikçi kayıtlı ama açık kaydı yoksa neden budur, adı yeniden söyletilmez; ödeme ve cari işinde neden ekranda", async () => {
    await tedarikciAc("Mor Bahçe", "mor bahce");
    for (const dil of ["tr", "en"] as const) {
      const red_ = redMetin(dil);
      const ertele = (arac: OpName, tedarikci = "mor bahçe") => konus(dil, dil === "tr" ? "mor bahçeyi bir hafta ertele" : "push mor bahçe back a week", arac, { tedarikci, sure: "hafta" });
      const fatura = await ertele("fatura_vadesi_ertele");
      assert.deepEqual(fatura.son, { tur: "ret", metin: red_.acikFaturaYok("Mor Bahçe") });
      assert.equal(fatura.soyle[0], red_.acikFaturaYok("Mor Bahçe"));
      const alim = await ertele("faturasiz_alim_ertele");
      assert.deepEqual([alim.son, alim.soyle[0], alim.ekranda], [{ tur: "ret", metin: red_.acikAlimYok("Mor Bahçe") }, soyleMetin(dil).ret, [red_.acikAlimYok("Mor Bahçe")]]);
      const odeme = await konus(dil, dil === "tr" ? "mor bahçe faturası ödendi" : "mor bahçe invoice paid", "fatura_odendi", { tedarikci: "mor bahçe", durum: "odendi" });
      assert.deepEqual([odeme.son, odeme.soyle[0]], [{ tur: "ret", metin: red_.acikFaturaYok("Mor Bahçe") }, soyleMetin(dil).ret]);
      // Kayıtlı olmayan ad yanlış duyulmuş olabilir
      assert.equal((await ertele("fatura_vadesi_ertele", "Yeşil Vadi")).soyle[0], soyleMetin(dil).adYok("Yeşil Vadi"));
    }
  });

  test("kişi panelin dilinden başka dilde söylediyse soru ve ret o dilde söylenir, ekranda panelin dilinde kalır; kart satırı açılmaz", async () => {
    await tedarikciAc("Lila Bahçe", "lila bahce");
    const once = await planlar();
    for (const [panel, kisi, ret, soz] of [
      ["tr", "en", "push lila bahçe back a week", "the price is an estimate"],
      ["en", "tr", "lila bahçeyi bir hafta ertele", "fiyatı tahmini yap"],
    ] as const) {
      const r = await konus(panel, ret, "fatura_vadesi_ertele", { tedarikci: "lila bahçe", sure: "hafta" });
      assert.deepEqual([r.soyle, r.ekranda], [[redMetin(kisi).acikFaturaYok("Lila Bahçe")], [redMetin(panel).acikFaturaYok("Lila Bahçe")]]);
      const e = await konus(panel, soz, "hammadde_tahmini", { hammadde: "Olmayan Malzeme", tahmini: true });
      assert.deepEqual(e.soyle, [soyleMetin(kisi).adYok("Olmayan Malzeme")]);
    }
    assert.equal(await planlar(), once);
  });

  test("ödenmemiş faturası tedarikçinin diğer adıyla kayıtlıysa 'fatura yok' denmez, o fatura bulunur", async () => {
    await db().insert(s.suppliers).values({ key: "manav hasan", name: "Manav Hasan", aliases: ["HASAN YILMAZ TARIM ÜRÜNLERİ"], paymentTermDays: 30, paymentMethod: "havale" });
    await db().insert(s.invoices).values({ date: "2027-01-02", supplier: "HASAN YILMAZ TARIM ÜRÜNLERİ", invoiceNo: "HY-1", category: "market", amount: 640, payable: 640, unpaid: true, branchId: "tuzla" });
    for (const dil of ["tr", "en"] as const) {
      for (const [arac, girdi] of [
        ["fatura_vadesi_ertele", { tedarikci: "manav hasan", sure: "hafta" }],
        ["fatura_odendi", { tedarikci: "manav hasan", durum: "odendi" }],
      ] as const) {
        const { son } = await konus(dil, "manav hasanın faturasını bir hafta ertele, ödendi", arac, girdi);
        assert.equal(son.tur, "kart", `${arac}: ${JSON.stringify(son)}`);
        assert.ok(JSON.stringify((son as { kart: OpCard }).kart.lines).includes("HY-1"), arac);
      }
    }
  });

  test("söylenen ad birden çok tedarikçiye uyuyorsa ya da kartı yoksa kesin 'fatura yok' denmez", async () => {
    await tedarikciAc("Özsüt Pasta", "ozsut pasta");
    await tedarikciAc("Süt Dünyası", "sut dunyasi");
    await db().insert(s.invoices).values({ date: "2027-01-02", supplier: "Kartsız Toptan", invoiceNo: "KT-1", category: "market", amount: 50, payable: 50, unpaid: false, branchId: "tuzla" });
    const ertele = (tedarikci: string) => konus("tr", `${tedarikci} faturasını bir hafta ertele`, "fatura_vadesi_ertele", { tedarikci, sure: "hafta" });
    for (const ad of ["süt", "Kartsız Toptan"]) assert.doesNotMatch(JSON.stringify((await ertele(ad)).son), /ödenmemiş fatura yok/, ad);
    assert.equal((await ertele("Özsüt")).soyle[0], redMetin("tr").acikFaturaYok("Özsüt Pasta"));
  });

  const FATURA_ISLERI = [
    ["fatura_vadesi_ertele", { sure: "hafta" }],
    ["fatura_vadesi_ayarla", { vade: "2027-01-20" }],
    ["fatura_odendi", { durum: "odendi" }],
  ] as const;

  test("adı yalnız şirket ekiyle ayrılan öbür tedarikçinin faturasına kart açılmaz", async () => {
    const ortak = { paymentTermDays: 30, paymentMethod: "havale" } as const;
    await db().insert(s.suppliers).values([
      { key: "yilmaz gida", name: "Yılmaz Gıda", aliases: ["Peynirci"], taxNumber: "2222222220", ...ortak },
      { key: "yilmaz gida as", name: "Yılmaz Gıda A.Ş.", taxNumber: "1111111111", ...ortak },
    ]);
    await db().insert(s.invoices).values({ date: "2027-01-02", supplier: "YILMAZ GIDA A.Ş.", supplierTaxNumber: "1111111111", invoiceNo: "YG-1", category: "sut", amount: 900, payable: 900, unpaid: true, branchId: "tuzla" });
    for (const [arac, girdi] of FATURA_ISLERI) {
      const { son } = await konus("tr", "peynircinin faturası", arac, { tedarikci: "peynirci", ...girdi });
      assert.deepEqual(son, { tur: "ret", metin: redMetin("tr").acikFaturaYok("Yılmaz Gıda") }, arac);
    }
  });

  test("iki tedarikçinin diğer adı aynıysa hangisi olduğu sorulur, seçilenin faturasına kart açılır", async () => {
    const ortak = { aliases: ["Halci"], paymentTermDays: 30, paymentMethod: "havale" as const };
    await db().insert(s.suppliers).values([{ key: "kasap veli", name: "Kasap Veli", ...ortak }, { key: "bakkal ali", name: "Bakkal Ali", ...ortak }]);
    const fatura = (supplier: string, invoiceNo: string) => ({ date: "2027-01-02", supplier, invoiceNo, category: "market" as const, amount: 300, payable: 300, unpaid: true, branchId: "tuzla" });
    await db().insert(s.invoices).values([fatura("KASAP VELİ", "KV-1"), fatura("BAKKAL ALİ", "BA-1")]);
    for (const [arac, girdi] of FATURA_ISLERI) {
      const istek = { tedarikci: "halci", ...girdi };
      const { son } = await konus("tr", "halcinin faturası", arac, istek);
      assert.equal(son.tur, "soru", `${arac}: ${JSON.stringify(son)}`);
      const adlar = (son as { soru: { options: { value: string }[] } }).soru.options.map((o) => o.value);
      assert.deepEqual([...adlar].sort(), ["Bakkal Ali", "Kasap Veli"], arac);
      for (const [i, ad] of adlar.entries()) {
        const secilen = await konus("tr", "halcinin faturası", arac, istek, i, (gordugu) => ({ ...istek, ...(gordugu ? { tedarikci: gordugu } : {}) }));
        assert.equal(secilen.son.tur, "kart", `${arac} ${ad}: ${JSON.stringify(secilen.son)}`);
        assert.ok(JSON.stringify((secilen.son as { kart: OpCard }).kart.lines).includes(ad === "Bakkal Ali" ? "BA-1" : "KV-1"), `${arac} ${ad}`);
      }
    }
  });

  test("söylenen ad yapılacak işin yönünü söyler: giderin bitişi kaldırılırken bitirme, ödemesi istenen faturada ödeme denmez", async () => {
    const { planOp } = await plan();
    await tedarikciAc("Gri Bahçe", "gri bahce");
    await db().insert(s.invoices).values({ date: "2027-01-02", supplier: "Gri Bahçe", invoiceNo: "GB-1", category: "sut", amount: 100, payable: 100, unpaid: true, branchId: "tuzla" });
    await db().insert(s.fixedExpenses).values({ name: "Jeneratör kirası", amount: 100, startMonth: "2026-10", endMonth: "2027-02", branchId: "tuzla", section: "genel" });
    const soyle = async (arac: OpName, girdi: object, dil: Dil, status: "pending" | "done" = "pending") =>
      kartSozu({ card: await planOp(x.t.me, arac, girdi, { scope: "tuzla", kanal: "ses", dil }), status }, { dil, ikinci: false, geriAlinir: false });
    const fatura = (durum: string) => ({ tedarikci: "Gri Bahçe", durum });
    const gider = (ay: string | null) => ({ kayit: "Jeneratör kirası", ay });
    assert.match(await soyle("fatura_odendi", fatura("odeme_talep_edildi"), "tr"), /^Faturanın ödemesini isteme: İşletme geneli\. Ekranda hazır/);
    assert.match(await soyle("fatura_odendi", fatura("odeme_talep_edildi"), "tr", "done"), /^Yapıldı\. Faturanın ödemesini isteme: İşletme geneli\.$/);
    assert.match(await soyle("fatura_odendi", fatura("odeme_talep_edildi"), "en"), /^Requesting payment of an invoice: /);
    assert.match(await soyle("fatura_odendi", fatura("odendi"), "tr"), /Ekrandaki ödemeyi yazayım mı\?$/);
    assert.match(await soyle("sabit_gider_bitir", gider(null), "tr"), /^Sabit giderin bitişini kaldırma: Jeneratör kirası/);
    assert.match(await soyle("sabit_gider_bitir", gider(null), "en"), /^Removing a fixed cost’s end: Jeneratör kirası/);
    assert.match(await soyle("sabit_gider_bitir", gider("2027-03"), "tr"), /^Sabit gideri bitirme: Jeneratör kirası/);
    await db().delete(s.invoices);
  });

  test("tamam işaretine not: kişi nedenini duyar, sorun olarak işaretlemesi sorulur", async () => {
    const [l] = await db().insert(s.checklistTemplates).values({ name: "Açılış", branchId: "tuzla", opensAt: "08:00", dueAt: "20:00", activeFrom: new Date("2026-12-01T06:00:00Z") }).returning();
    await db().insert(s.checklistItems).values({ templateId: l.id, label: "Lavabo", sortOrder: 1 });
    for (const [dil, soz, beklenen] of [
      ["tr", "lavabo tamam ama sabun azalmış", "Tamam işaretine not yazılmaz. Lavabo için sorun varsa sorun olarak işaretleyelim mi?"],
      ["en", "the sink is fine but low on soap", "A fine answer takes no note. If there’s an issue with Lavabo, shall we mark it as an issue?"],
    ] as const) {
      const k = await konus(dil, soz, "kontrol_maddesi_yanitla", { madde: "Lavabo", durum: "tamam", aciklama: "sabun azalmış" });
      assert.deepEqual([k.son, k.soyle[0]], [{ tur: "ret", metin: beklenen }, beklenen]);
    }
  });

  test("kişiye bağlı satırı olan kart sesle açılmaz", async () => {
    const { sesKartDenetimi } = await import("../src/server/assistant-ops/ses-kanali");
    const satir = { label: "Tahmin", to: "1" };
    const dene = (card: Pick<OpCard, "lines" | "money">, ctx: Parameters<typeof sesKartDenetimi>[2], branch: string | null = "tuzla") => sesKartDenetimi("harcama_ekle", { card, branch }, ctx, "tr");
    assert.doesNotThrow(() => dene({ lines: [satir], money: [] }, { kanal: "ses" }));
    assert.throws(() => dene({ lines: [{ ...satir, personal: true }], money: [] }, { kanal: "ses" }), { message: red.sesUcret });
    assert.throws(() => dene({ lines: [], money: [{ label: "x", delta: 1, personal: true }] }, { kanal: "ses" }), { message: red.sesUcret });
    assert.doesNotThrow(() => dene({ lines: [{ ...satir, personal: true }], money: [] }, {}));
    for (const sube of [null, ALL_BRANCHES, "tuzla"]) assert.doesNotThrow(() => dene({ lines: [], money: [] }, { kanal: "ses", yalnizSube: "tuzla" }, sube));
  });

  test("sesli soru yazılı hakkı yemez; iki sayaç ayrı dolar", async () => {
    const { startAssistantCall } = await import("../src/server/ai/claude");
    // Satırın anını veritabanı yazar: gün onun saatiyle
    const [{ an }] = await db().execute<{ an: string }>(sql`select now()::text as an`);
    const now = new Date(an);
    const ses = (n: number) => startAssistantCall(x.t.me.id, n, now, { ses: true });
    assert.ok((await ses(2)) !== null && (await ses(2)) !== null, "iki sesli soru");
    assert.equal(await ses(2), null, "sesli sınır doldu");
    assert.ok((await startAssistantCall(x.t.me.id, 1, now)) !== null, "yazılı hak duruyor");
    assert.equal(await startAssistantCall(x.t.me.id, 1, now), null);
    assert.ok((await ses(3)) !== null, "yazılı sınır sesi kapatmaz");
  });

  test("aylık harcama: bu ayın sesli görüşmeleri, kaydı gelmeyenler ve köprü", async () => {
    const now = new Date(NOW);
    const ac_ = (kimlik: string, kanal: "sesli" | "yazili", an = now) => oturumKaydet(db(), { kimlik, userId: x.t.me.id, userName: "A", rol: "admin", kanal, kapsam: "hepsi", sube: "tuzla" }, 99, an);
    const a = await ac_("oturum-a-aaaaaaaaaa", "sesli");
    await ac_("oturum-b-aaaaaaaaaa", "sesli");
    await ac_("oturum-c-aaaaaaaaaa", "yazili");
    await ac_("oturum-d-aaaaaaaaaa", "sesli", new Date("2026-12-20T09:00:00Z"));
    assert.ok(a.ok, "oturum yazıldı");
    const g = (conversationId: string, o: Partial<typeof s.asistanGorusmeleri.$inferInsert>) => ({ conversationId, kanal: "sesli" as const, createdAt: now, ...o });
    await db()
      .insert(s.asistanGorusmeleri)
      .values([
        g("c1", { oturumId: a.id, usd: 1.5, kredi: 900, sureSn: 60 }),
        g("c2", { kredi: 2000, sureSn: 120 }),
        g("c3", { sureSn: 30 }),
        g("c4", { usd: 50, kanal: "yazili" }),
        g("c5", { usd: 70, createdAt: new Date("2026-12-20T09:00:00Z") }),
      ]);
    await db().insert(s.aiCalls).values([
      { feature: "asistan_ses", model: "m", status: "ok", costUsd: 0.25, at: now },
      { feature: "asistan", model: "m", status: "ok", costUsd: 9, at: now },
    ] as never);
    assert.deepEqual(await sesAyToplami(db(), now), { usd: 1.5, kredi: 2000, usdsuzSn: 150, kredisizSn: 30, kayitsiz: 1, kopruUsd: 0.25 });
  });

  test("görüşmenin şubesi ve iş ölçümü", async () => {
    const now = new Date(NOW);
    const o = await oturumKaydet(db(), { kimlik: "oturum-olcum-aaaaaa", userId: x.t.me.id, userName: "A", rol: "admin", kanal: "sesli", kapsam: "hepsi", sube: "tuzla" }, 99, now);
    assert.ok(o.ok, "oturum yazıldı");
    const g = await sesGorusmesi(db(), "oturum-olcum-aaaaaa");
    assert.deepEqual([g?.userId, g?.sube, g?.createdAt.getTime()], [x.t.me.id, "tuzla", now.getTime()]);
    assert.equal(await sesGorusmesi(db(), "yok-yok-yok-yok-yok"), null);
    await Promise.all([islemOlc(db(), o.id, 1200, false), islemOlc(db(), o.id, 3400, true), islemOlc(db(), o.id, 800, false)]);
    const [r] = await db().select().from(s.asistanOturumlari).where(eq(s.asistanOturumlari.id, o.id));
    assert.deepEqual([r.islemSayisi, r.islemMs, r.islemEnUzunMs, r.islemHatasi], [3, 5400, 3400, 1]);
    // Görüşmeler ekranı ölçümü oturumdan okur; oturumu silinmiş eski görüşme de listede kalır
    await db().insert(s.asistanGorusmeleri).values([{ conversationId: "olcum-1", oturumId: o.id, kanal: "sesli", createdAt: now }, { conversationId: "olcum-2", kanal: "sesli", createdAt: now }]);
    const liste = (await gorusmeListesi(db(), 10)).filter((l) => l.conversationId.startsWith("olcum-"));
    assert.deepEqual(liste.map((l) => [l.conversationId, l.islemSayisi, l.islemMs, l.islemHatasi]), [["olcum-2", null, null, null], ["olcum-1", 3, 5400, 1]]);
  });
});
