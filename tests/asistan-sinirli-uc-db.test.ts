// Yazılı asistan şubelerle sınırlı yöneticide, uçtan (docs/ROLLER.md › Şubelerle sınırlı yönetici), gerçek Postgres'te: gerçek oturum, gerçek
// kilitler, kapılar ve akış; yalnız model sahte (tests/helpers/asistan-ucu.ts). Okuyucuların içeriği ve fark sınaması
// tests/asistan-kapsam-okuyucu-db.test.ts'te, kartların düğmeleri tests/asistan-sinirli-kart-db.test.ts'te. Koşum:
//   TEST_DATABASE_URL=postgres://localhost/deneme npm run test:db -- tests/asistan-sinirli-uc-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq, inArray, sql } from "drizzle-orm";

import { SINIRLI_ARACLAR, SINIRLI_KANALLAR, type AsistanKanali } from "../src/lib/assistant/arac-kapsami";
import { asistanHata } from "../src/lib/assistant/hata-metin";
import { isOpName } from "../src/lib/assistant/op-specs";
import type { OpOutcome } from "../src/lib/assistant/ops";
import { sinirMetin } from "../src/lib/assistant/sinir-metin";
import { KUME_ONEKI } from "../src/lib/branches";
import { addDays, todayTR } from "../src/lib/reminders";
import type { KapsamKisisi } from "../src/lib/yonetici-kapsami";
import * as s from "../src/server/db/schema";
import { type AsistanUcu, asistanUcu, type Cagri, kartOf, sonOlay, type UcYaniti } from "./helpers/asistan-ucu";
import { KAFE_MALZEMESI, type Kisi, SUBELER, type Sube, type Supurme, supurmeKur } from "./helpers/panel-supurmesi";

const SUNUCU = process.env.YONETICI_KAPSAMI_TEST_DATABASE_URL;
const { kapali: KAPALI } = sinirMetin("tr");
const CALISAN: Record<Sube, string> = { tuzla: "Selin Korkmaz", marina: "Berk Aydın", nairobi: "Wanjiku Otieno", mombasa: "Amina Juma" };
const VARDIYADA: Record<Sube, string> = { tuzla: "Tolga Er", marina: "Pelin Ay", nairobi: "Achieng Odhiambo", mombasa: "Bakari Mwangi" };

describe("yazılı asistan şubelerle sınırlı yöneticide: uç", { skip: !SUNUCU && "YONETICI_KAPSAMI_TEST_DATABASE_URL yok" }, () => {
  let k: Supurme;
  let u: AsistanUcu;

  before(async () => {
    assert.ok(SUNUCU, "sunucu");
    k = await supurmeKur(SUNUCU, `lm_sinirli_uc_${process.pid}`);
    u = await asistanUcu(k);
    for (const b of SUBELER) {
      await k.db.update(s.staff).set({ name: CALISAN[b] }).where(eq(s.staff.branchId, b));
      await k.db.update(s.shifts).set({ personRef: `n:${VARDIYADA[b].toLocaleLowerCase("tr")}`, personName: VARDIYADA[b] }).where(eq(s.shifts.branchId, b));
      await k.db.insert(s.cashOuts).values({ branchId: b, date: k.dun, amount: 211, kind: "harcama", store: "Köşe Market", description: "süt", docType: "fatura", createdByName: "x" });
    }
    await k.db.update(s.users).set({ name: sql`'Hesapsahibi' || ${s.users.id}` });
    // Yabancı para birimli şubeye fatura ve hatırlatıcı yazılamaz (P3)
    await k.db.delete(s.invoices).where(inArray(s.invoices.branchId, ["nairobi", "mombasa"]));
    await k.db.delete(s.reminders).where(inArray(s.reminders.branchId, ["nairobi", "mombasa"]));
    for (const branchId of ["tuzla", "marina"]) await k.db.insert(s.stockLedgerPeriods).values({ branchId, openingCountMonth: addDays(`${k.ay}-01`, -1).slice(0, 7), startsOn: `${k.ay}-01`, status: "acik", createdBy: "x" });
    const Z = { zNo: 41, receipts: 321, zTotal: 98_765, cash: 60_000, card: 38_765, mealCard: 0, online: 0, other: 0, offRevenue: 0, discounts: 0, openingCash: 500, cashOut: 17_002, countedCash: 43_000, handedOver: 498, cashDiff: 0 };
    for (const b of ["tuzla", "marina"]) await k.db.update(s.posDayReports).set({ z: sql`${s.posDayReports.z} || ${JSON.stringify(Z)}::jsonb` }).where(eq(s.posDayReports.branchId, b));
    await k.db.insert(s.reminders).values({ title: "IZ-GENEL ödeme", amount: 70, dueDate: k.bugun, anchorDate: k.bugun, repeat: "monthly" });
  });
  beforeEach(() => k.db.delete(s.aiCalls));
  after(async () => {
    u?.kapat();
    await k?.kapat();
  });

  const OKUMALAR = (): [string, Record<string, unknown>][] => [
    ["ay_ozeti", { ay: k.ay }],
    ["odemeler", {}],
    ["kasa_raporlari", { baslangic: k.dun, bitis: k.dun }],
    ["zayi_ikram", { gun: k.dun }],
    ["karaoke_ozeti", { ay: k.ay }],
    ["gun_sonu", { baslangic: k.dun }],
    ["gunluk_satislar", { baslangic: k.dun }],
    ["asilpos_durumu", {}],
    ["menu_durumu", {}],
    ["vardiya", {}],
    ["bugun_ozeti", {}],
    ["bekleyen_isler", {}],
    ["stok_tahmini", { hepsi: true }],
    ["stok_durumu", { hepsi: true }],
    ["stok_donemi", {}],
    ["stok_hareketleri", {}],
    ["kasadan_cikanlar", { baslangic: k.dun }],
    ["gunluk_ciro_kiyas", { baslangic: k.dun }],
  ];
  /** Tek şube okuyan araçlar: "Tümü"de şubeyi söylemek gerekir */
  const TEK_SUBELIK = ["stok_tahmini", "stok_durumu", "stok_donemi", "stok_hareketleri", "gunluk_satislar"];
  const okumalar = (sube?: string): Cagri[] => OKUMALAR().map(([name, input]) => ({ name, input: sube && !["asilpos_durumu", "menu_durumu", "bugun_ozeti", "bekleyen_isler"].includes(name) ? { ...input, sube } : input }));
  const sonucOf = (y: UcYaniti, ad: string) => {
    const r = y.sonuclar.find((x) => x.ad === ad);
    assert.ok(r, `${ad}: sonuç yok`);
    assert.equal(r.hata, false, `${ad}: ${r.metin}`);
    return JSON.parse(r.metin) as Record<string, ReturnType<typeof JSON.parse>>;
  };
  const planSayisi = async () => (await k.db.select({ id: s.assistantOps.id }).from(s.assistantOps)).length;
  const soruSayisi = async () => (await k.db.select({ id: s.aiCalls.id }).from(s.aiCalls)).length;
  const izsiz = (metin: string, gorur: readonly Sube[], ne: string) => {
    for (const b of SUBELER) if (!gorur.includes(b)) assert.doesNotMatch(metin, new RegExp(`iz-${b}|\\b${b}\\b|${CALISAN[b]}|${VARDIYADA[b]}`, "i"), `${ne}: ${b}`);
    assert.ok(!metin.includes(KUME_ONEKI), `${ne}: küme belirteci`);
  };

  test("kafesi olan sınırlı yöneticiye açık; yalnız mağazası ya da online kanalı olana 401, soru satırı açılmaz", async () => {
    for (const kisi of ["n", "t"] as const)
      await k.kisiyle(kisi, {}, async () => {
        const d = await u.durum();
        assert.deepEqual([d.status, ((await d.json()) as { state: string }).state], [200, "on"], kisi);
        const y = await u.sor([]);
        assert.deepEqual([y.status, sonOlay(y)?.type], [200, "done"], kisi);
      });
    assert.equal(await soruSayisi(), 2);
    for (const kisi of ["l", "ikiMagaza", "magazaKanal", "kanal"] as const)
      await k.kisiyle(kisi, {}, async () => {
        assert.equal((await u.durum()).status, 401, kisi);
        const y = await u.sor([]);
        assert.deepEqual([y.status, y.govde, y.istekler.length], [401, { error: asistanHata("tr").oturum }, 0], kisi);
      });
    assert.equal(await soruSayisi(), 2);
  });

  test("18 okumanın hepsi kendi oturumuyla yanıt verir: kilit atlanmadan, hiçbiri \"okunamadı\" demeden; öbür şubenin izi yok", async () => {
    const { ASSISTANT_TOOLS } = await import("../src/server/ai/assistant/tools");
    const acik = ASSISTANT_TOOLS.map((t) => t.name).filter((a) => SINIRLI_ARACLAR.has(a)).sort();
    assert.deepEqual(OKUMALAR().map(([ad]) => ad).sort(), acik.filter((a) => !isOpName(a)), "açık her okuma sınanıyor");
    for (const [kisi, sube, gorur] of [["t", undefined, ["tuzla"]], ["t", "Tuzla", ["tuzla"]], ["n", "Marina", ["tuzla", "marina"]], ["n", undefined, ["tuzla", "marina"]]] as const) {
      const ne = `${kisi} ${sube}`;
      const y = await u.kisi(kisi, [okumalar(sube)]);
      assert.deepEqual([y.status, sonOlay(y)?.type], [200, "done"], ne);
      assert.deepEqual(y.istekler[0].tools!.map((t) => t.name).sort(), acik, `${ne}: modele giden liste`);
      assert.deepEqual(y.sonuclar.map((r) => r.ad), OKUMALAR().map(([ad]) => ad), ne);
      for (const r of y.sonuclar) {
        // Küme seçiliyken tek şubelik araç şubeyi sorar; öbürleri yanıt verir
        if (kisi === "n" && !sube && TEK_SUBELIK.includes(r.ad)) assert.match(r.metin, /Tuzla.*Marina/, `${ne} ${r.ad}: şube sorulur`);
        else assert.equal(r.hata, false, `${ne} ${r.ad}: ${r.metin}`);
        // Marina'da karaoke yok: aracın kendi kısa metni
        if (sube === "Marina" && r.ad === "karaoke_ozeti") assert.equal(r.metin, '{"kapsam":"Marina","kapali":"Karaoke bu şubede kullanılmıyor"}');
        else assert.doesNotMatch(r.metin, /okunamadı|"kapali":/, `${ne} ${r.ad}: ${r.metin}`);
      }
      izsiz(JSON.stringify([y.istekler[0].system, y.sonuclar, y.olaylar]), gorur, ne);
      if (kisi === "t") assert.doesNotMatch(JSON.stringify(y.sonuclar), /IZ-GENEL/, ne);
      assert.equal(y.konsol, "", ne);
    }
  });

  test("kapalı ve uydurma bütün adlar tek ret alır; listede yoklar, girdilerine bakılmaz", async () => {
    const { ASSISTANT_TOOLS, MANAGER_TOOLS } = await import("../src/server/ai/assistant/tools");
    const bilinen = [...ASSISTANT_TOOLS, ...MANAGER_TOOLS].map((t) => t.name);
    const acik = new Set(ASSISTANT_TOOLS.map((t) => t.name).filter((a) => SINIRLI_ARACLAR.has(a)));
    const adlar = [...new Set([...bilinen, ...SINIRLI_ARACLAR, "uydurma_arac", "__proto__", "constructor", "", "sql", "marina"])].filter((a) => !acik.has(a));
    assert.ok(adlar.includes("urun_karliligi") && adlar.includes("gelir_gider") && adlar.length > 30, "olumlu denetim");
    for (const input of [{}, { sube: "Marina" }, null, "x"]) {
      const y = await u.kisi("t", [adlar.map((name) => ({ name, input }))]);
      assert.deepEqual([...new Set(y.sonuclar.map((r) => `${r.hata} ${r.metin}`))], [`true ${KAPALI}`]);
      assert.equal(y.sonuclar.length, adlar.length);
    }
  });

  test("anahtar kapanınca uç, okuyucular ve kart düğmeleri birlikte kapanır; kart beklemede kalır", async () => {
    const anahtar = SINIRLI_KANALLAR as Record<AsistanKanali, boolean>;
    const { assistantReads: r } = await import("../src/server/assistant-reads");
    const okuyucular: Record<string, () => Promise<unknown>> = {
      today: () => r.today(),
      pending: () => r.pending(),
      stockAccess: () => r.stockAccess(),
      cashOuts: () => r.cashOuts(k.dun, k.dun, null),
      cashOutInvoices: () => r.cashOutInvoices(null),
      dailyRevenue: () => r.dailyRevenue(null),
      monthRevenue: () => r.monthRevenue(null, [k.ay]),
      comparison: () => r.comparison(null, new Date()),
    };
    const kart = kartOf(await u.kisi("t", [[{ name: "zayi_ikram_ekle", input: { sube: "Tuzla", tur: "zayi", hammadde: KAFE_MALZEMESI, miktar: 2, neden: "anahtar" } }]], { ek: { message: "ekle" } }));
    assert.ok(kart, "kart açıldı");
    const satir = async () => (await k.db.select().from(s.assistantOps).where(eq(s.assistantOps.id, kart.id)))[0];
    const once = await satir();
    // Olumlu denetim: anahtar açıkken okuyucular sınırlı oturumla okur; komisyon ve içgörüler kapalı kalır
    for (const kisi of ["n", "t"] as const)
      await k.kisiyle(kisi, {}, async () => {
        for (const [ad, oku] of Object.entries(okuyucular)) assert.notEqual(await oku(), undefined, `${kisi} ${ad}`);
        for (const oku of [() => r.commission(null), () => r.insights(null, new Date())]) await assert.rejects(oku(), /yalnız yöneticiye/, kisi);
      });
    anahtar.yazili = false;
    try {
      await k.kisiyle("t", {}, async () => {
        assert.equal((await u.durum()).status, 401);
        assert.equal((await u.sor([])).status, 401);
        for (const [ad, oku] of Object.entries(okuyucular)) await assert.rejects(oku(), /yalnız yöneticiye|oturum ister/, ad);
        const { oku, vazgec, geriAl, bas } = u.dugmeler;
        for (const [ad, is] of Object.entries({ oku, vazgec, geriAl, bas })) {
          const y: OpOutcome = await is(kart.id);
          assert.deepEqual([y.status, y.message, y.current], ["refused", KAPALI, undefined], ad);
        }
      });
      // Bütün şubeleri gören yönetici ve müdür anahtara bağlı değil
      for (const kisi of ["genel", "mudur"] as const) await k.kisiyle(kisi, {}, async () => assert.equal((await u.durum()).status, 200, kisi));
    } finally {
      anahtar.yazili = true;
    }
    assert.deepEqual(await satir(), once);
    await k.kisiyle("t", {}, async () => assert.equal((await u.dugmeler.onayla(kart.id)).status, "done", "olumlu denetim"));
  });

  test("açık ekran kapalı sayfaysa bağlam işletmenin adını yazmaz; bütün şubeleri gören yöneticinin satırı aynı", async () => {
    const baglam = async (kisi: Kisi) => JSON.stringify((await u.kisi(kisi, [], { ek: { page: { path: "/panel/kapsam-disi" } } })).istekler);
    for (const kisi of ["n", "t"] as const) {
      const y = await baglam(kisi);
      assert.match(y, /açık ekranı: Panel \(\/panel\/kapsam-disi\)/, kisi);
      assert.doesNotMatch(y, /L'Affogato/, kisi);
    }
    assert.match(await baglam("genel"), /açık ekranı: L'Affogato \(\/panel\/kapsam-disi\)/);
  });

  test("hafıza: sınırlanmadan önce yazılan not ne okunur ne modele gider", async () => {
    await k.db.insert(s.assistantPrefs).values({ userId: k.ids.t, key: "kira", value: "GIZLI-NOT" });
    await u.kapsam("t", null);
    try {
      assert.match(JSON.stringify((await u.kisi("t", [])).istekler), /GIZLI-NOT/, "olumlu denetim");
    } finally {
      await u.kapsam("t", ["tuzla"]);
    }
    // Tablo yokken de yanıt verir: okuma hiç yapılmıyor
    await k.db.execute(sql`alter table assistant_prefs rename to assistant_prefs_yok`);
    try {
      const y = await u.kisi("t", []);
      assert.deepEqual([y.status, y.konsol], [200, ""]);
      assert.doesNotMatch(JSON.stringify(y.istekler), /GIZLI-NOT/);
    } finally {
      await k.db.execute(sql`alter table assistant_prefs_yok rename to assistant_prefs`);
    }
  });

  // ---------------------------------------------------------------- Fiş fotoğrafı

  test("fiş fotoğrafı: olmayan, başkasının ve kendi fişi aynı 400; fişe bakılmaz, soru sayılmaz", async () => {
    const ekle = async (kim: number) => (await k.db.insert(s.photos).values({ kind: "fis", storageKey: randomUUID(), contentType: "image/jpeg", sizeBytes: 1, createdBy: kim, createdByName: "x", expiresAt: new Date(Date.now() + 864e5) }).returning({ id: s.photos.id }))[0].id;
    const [kendi, baska] = [await ekle(k.ids.t), await ekle(k.ids.genel)];
    for (const id of [kendi, baska, 999_999]) {
      const y = await u.kisi("t", [], { ek: { photo: { id } } });
      assert.deepEqual([y.status, y.govde, y.istekler.length], [400, { error: KAPALI, code: "photo" }, 0], String(id));
    }
    assert.equal(await soruSayisi(), 0);
    // Alan modele gösterilmez; uydurup verirse kart da açılmaz, fişin kime ait olduğu yanıttan anlaşılmaz
    const sayi = await planSayisi();
    const kartlar: [string, Record<string, unknown>][] = [
      ["harcama_ekle", { sube: "Tuzla", kategori: "Deneme gideri", tutar: 44, tarih: k.bugun }],
      ["kasadan_cikan_ekle", { sube: "Tuzla", tur: "harcama", tutar: 33, yer: "Migros", belge: "fis", harcamalaraYaz: false }],
    ];
    for (const [name, input] of kartlar) {
      const y = await u.kisi("t", [kendi, baska, 999_999].map((fisFotografi) => [{ name, input: { ...input, fisFotografi } }]), { ek: { message: "ekle" } });
      assert.deepEqual(y.sonuclar.map((r) => [r.hata, r.metin]), [[true, KAPALI], [true, KAPALI], [true, KAPALI]], `${name} ${y.konsol}`);
      // Olumlu denetim: fişsiz aynı girdi kart açar (kartlar sırayla: birincisi beklerken ikincisi de açılır)
      assert.ok(kartOf(await u.kisi("t", [[{ name, input }]], { ek: { message: "ekle" } })), name);
      const tanim = y.istekler[0].tools!.find((t) => t.name === name) as unknown as { input_schema: { properties: object } };
      assert.ok(!("fisFotografi" in tanim.input_schema.properties), name);
    }
    assert.equal(await planSayisi(), sayi + kartlar.length, "yalnız olumlu denetimin kartları");
    // Bütün şubeleri gören yöneticide fişin kendi denetimi sürer
    assert.notEqual((await u.kisi("genel", [], { ek: { photo: { id: 999_999 } } })).govde?.error, KAPALI);
  });

  // ---------------------------------------------------------------- Akış sürerken daralan hesap

  test("akış sürerken hesabı kapanan, rolü düşen, kapsamı daralan ya da genişleyen kişide araç çalışmaz; akış oturum hatasıyla biter, model yeni tur almaz", async () => {
    const IKI = ["tuzla", "marina", "online"];
    const hesap = (v: Partial<typeof s.users.$inferInsert>) => () => k.db.update(s.users).set(v).where(eq(s.users.id, k.ids.n));
    const degisimler: [string, () => Promise<unknown>][] = [
      ["kapsam daraldı", () => u.kapsam("n", ["tuzla"])],
      ["kapsam daraldı, oturumlar düştü", () => u.kapsam("n", ["tuzla"], true)],
      ["kapsam başka şube", () => u.kapsam("n", ["nairobi"])],
      ["bütün şubelere açıldı", () => u.kapsam("n", null)],
      ["hesap kapandı", hesap({ active: false })],
      ["rolü personel oldu", hesap({ role: "staff", branchId: "tuzla", branchScoped: false })],
      ["rolü müdür oldu", hesap({ role: "manager", branchId: "tuzla", branchScoped: false })],
    ];
    const ikinci: Cagri[] = [
      { name: "kasa_raporlari", input: { baslangic: k.dun, bitis: k.dun, sube: "Marina" } },
      { name: "stok_durumu", input: { sube: "Marina" } },
      { name: "mal_girisi_ekle", input: { sube: "Marina", hammadde: KAFE_MALZEMESI, miktar: 3 } },
    ];
    const sor = (arada?: (n: number) => Promise<unknown>) => u.kisi("n", [[{ name: "vardiya", input: {} }], ikinci], { ek: { message: "ekle" }, arada });
    const olumlu = await sor();
    assert.deepEqual([olumlu.istekler.length, sonOlay(olumlu)?.type, kartOf(olumlu)?.branch, olumlu.sonuclar.filter((r) => r.hata)], [3, "done", "Marina", []], "olumlu denetim");
    for (const dil of ["tr", "en"] as const)
      for (const [ad, degis] of degisimler) {
        await k.db.update(s.users).set({ locale: dil }).where(eq(s.users.id, k.ids.n));
        const sayi = await planSayisi();
        await k.db.delete(s.aiCalls);
        try {
          const y = await sor(async (n) => (n === 1 ? degis() : undefined));
          const son = sonOlay(y);
          assert.deepEqual([son?.type, son?.type === "error" && son.code, son?.type === "error" && son.message], ["error", "session", asistanHata(dil).hesapDegisti], `${ad} ${dil}`);
          assert.equal(y.istekler.length, 2, `${ad}: model yeni tur almadı`);
          assert.equal(kartOf(y), undefined, ad);
          assert.equal(await planSayisi(), sayi, ad);
          // Birinci turun (değişmeden önceki) yanıtı geldi; ikinci turdan hiçbir veri akışa düşmedi
          assert.doesNotMatch(JSON.stringify(y.olaylar), /98\.?765|iz-marina/i, ad);
          const [kayit] = await k.db.select().from(s.aiCalls);
          assert.deepEqual([kayit.status === "running", kayit.errorCode], [false, "session"], `${ad}: kayıt kapandı`);
        } finally {
          await hesap({ active: true, role: "admin", branchId: null, locale: null })();
          await u.kapsam("n", IKI);
        }
      }
  });

  test("bütün şubeleri görürken sorup akış sürerken sınırlanan kişi: oturumu yeniden okuyan araç ve ondan sonrakiler sonuç vermez, akış oturum hatasıyla biter; sınırlanmayan kişide fazladan oturum okuması yok", async () => {
    const sor = (arada?: (n: number) => Promise<unknown>) => u.kisi("genel", [[{ name: "bugun_ozeti", input: {} }], [{ name: "kasa_raporlari", input: { baslangic: k.dun, bitis: k.dun, sube: "Marina" } }]], { arada });
    const olumlu = await sor();
    assert.deepEqual([sonOlay(olumlu)?.type, olumlu.sonuclar.filter((r) => r.hata)], ["done", []], "olumlu denetim");
    try {
      const y = await sor(async (n) => (n === 0 ? u.kapsam("genel", ["tuzla"]) : undefined));
      const son = sonOlay(y);
      assert.deepEqual([son?.type, son?.type === "error" && son.code, y.istekler.length, y.sonuclar], ["error", "session", 1, []]);
    } finally {
      await u.kapsam("genel", null);
    }
    await k.kisiyle("genel", {}, async () => {
      await k.dal.getCurrentUser();
      assert.equal(k.tutucu.kisiDeposu.getStore()?.ayniKisi, undefined);
    });
  });

  // ---------------------------------------------------------------- Bütün Türk lirası şubeleri kişinin

  test("bugun_ozeti: bütün Türk lirası şubeleri onun olsa da ürün maliyeti, hammadde fiyatı ve reçete satırı yok; bütün şubeleri gören yöneticide var", async () => {
    const [h] = await k.db.select().from(s.ingredients).where(eq(s.ingredients.name, KAFE_MALZEMESI));
    const [fatura] = await k.db.select({ id: s.invoices.id }).from(s.invoices).where(eq(s.invoices.branchId, "tuzla")).limit(1);
    const [fiyatsiz] = await k.db.insert(s.ingredients).values({ name: "Fiyatsızşurup", category: h.category, unit: h.unit, packagePrice: 0, packageSize: 1000 }).returning();
    await k.db.insert(s.recipeItems).values({ productId: Number(k.kafeUrunu), ingredientId: fiyatsiz.id, qty: 5 });
    const [oneri] = await k.db.insert(s.recipeChangeRequests).values({ productId: Number(k.kafeUrunu), requestedBy: k.ids.genel, requestedByName: "Pelinsu", before: { note: null, items: [] }, after: { note: null, items: [] }, kind: "change" }).returning();
    const [bekleyen] = await k.db
      .insert(s.ingredientPriceHolds)
      .values({ ingredientId: h.id, invoiceId: fatura.id, productKey: "k", productName: "Süt 1L", factor: 1, quantity: 1, netTotal: 177, invoiceDate: k.dun, supplier: "Kaldi", packagePrice: 177, packageSize: 1000, prevPackagePrice: 97, prevPackageSize: 1000 })
      .returning();
    const IZ = /Fiyatsızşurup|reçete değişikliği|Hammadde zammı|Fiyat onayı|Fiyatı girilmemiş|önerilen fiyat|kâr götürüyor/;
    const oku = async (kisi: Kisi) => (await u.kisi(kisi, [[{ name: "bugun_ozeti", input: {} }]])).sonuclar[0];
    try {
      const tam = await oku("genel");
      for (const iz of [/Fiyatsızşurup/, /reçete değişikliği/, /Fiyat onayı/]) assert.match(tam.metin, iz, "olumlu denetim");
      const n = await oku("n");
      assert.equal(n.hata, false, n.metin);
      assert.doesNotMatch(n.metin, IZ);
      assert.match(n.metin, /"baslik":"\d+ iş bekliyor/);
    } finally {
      await k.db.delete(s.ingredientPriceHolds).where(eq(s.ingredientPriceHolds.id, bekleyen.id));
      await k.db.delete(s.recipeChangeRequests).where(eq(s.recipeChangeRequests.id, oneri.id));
      await k.db.delete(s.recipeItems).where(eq(s.recipeItems.ingredientId, fiyatsiz.id));
      await k.db.delete(s.ingredients).where(eq(s.ingredients.id, fiyatsiz.id));
    }
  });

  // ---------------------------------------------------------------- Mağazanın geçiş günü

  test("geçiş günü olan mağaza: kafelerin hammaddesi hiçbir aracın yanıtında yok; kafesi de olan kişide kendi kafesinde var", async () => {
    const { ASILPOS_GROUP } = await import("../src/lib/branch-settings/groups");
    const { putBranchSetting } = await import("../src/server/branch-settings");
    await k.db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, "nairobi", { switchDay: addDays(k.bugun, -40) }, "x"));
    await u.kapsam("t", ["tuzla", "nairobi"]);
    try {
      for (const [ne, sube, o] of [["adıyla", "Nairobi", {}], ["seçiliyken", undefined, { cerez: "nairobi" }], ["ekranın şubesi", undefined, { ek: { page: { path: "/panel/kasa", branch: "nairobi" } } }]] as const) {
        const y = await u.kisi("t", [[...okumalar(sube), { name: "stok_tahmini", input: { ...(sube ? { sube } : {}), malzeme: KAFE_MALZEMESI.slice(0, 6) } }]], o);
        assert.equal(y.sonuclar.length, 19, ne);
        for (const r of y.sonuclar) assert.doesNotMatch(r.metin, new RegExp(KAFE_MALZEMESI, "i"), `${ne} ${r.ad}`);
        assert.doesNotMatch(y.sonuclar.map((r) => r.metin).join(), /\/panel\/sayim\/tahmini/, ne);
      }
      assert.match(JSON.stringify((await u.kisi("t", [okumalar("Tuzla")])).sonuclar), new RegExp(KAFE_MALZEMESI), "olumlu denetim");
    } finally {
      await u.kapsam("t", ["tuzla"]);
    }
    // Kanal bir gün yalnız mağazası olana açılırsa da okuyucu kapalı; bütün şubeleri görende bugünkü gibi
    const { assistantReads } = await import("../src/server/assistant-reads");
    const MAGAZA: KapsamKisisi = { role: "admin", subeKapsami: ["nairobi"], anaIsletme: false };
    await k.cerezsiz(MAGAZA, () => assert.rejects(assistantReads.stock("nairobi"), (e: Error) => !e.message.includes(KAFE_MALZEMESI)));
    await k.cerezsiz(null, async () => assert.match(JSON.stringify(await assistantReads.stock("nairobi")), new RegExp(KAFE_MALZEMESI), "olumlu denetim"));
  });

  // ---------------------------------------------------------------- Sayılar

  test("gunluk_satislar: iki kasalı kişide \"Tümü\" tek şubeyi bütün şubeler gibi vermez, şubeleri sayar; adıyla sorulunca o şube", async () => {
    const sor = async (kisi: Kisi, input: object) => sonucOf(await u.kisi(kisi, [[{ name: "gunluk_satislar", input: { baslangic: k.dun, ...input } }]]), "gunluk_satislar");
    const tumu = await sor("n", {});
    assert.deepEqual([tumu.satislar, tumu.sube, tumu.toplam], [null, undefined, undefined]);
    assert.match(tumu.not, /Tuzla, Marina/);
    for (const sube of ["Tuzla", "Marina"]) assert.equal((await sor("n", { sube })).sube, sube);
    assert.equal((await sor("t", {})).sube, "Tuzla");
    // Bütün şubeleri gören yöneticide bugünkü gibi ilk kasa
    assert.equal((await sor("genel", {})).sube, "Tuzla");
  });

  test("bekleyen_isler: başlıkların sayısı kesilmemiş listeden, modelin verdiği sınırdan bağımsız; hatırlatıcılar geciken ve bugün ayrı", async () => {
    await k.db.insert(s.staffRequests).values(Array.from({ length: 12 }, (_, i) => ({ kind: "kapali-gun", subject: `gun:${addDays(k.bugun, 30 + i)}`, day: addDays(k.bugun, 30 + i), title: `Kapalı gün ${i}`, payload: { date: addDays(k.bugun, 30 + i), reason: "x", branchId: "tuzla" }, requestedByName: "x", status: "pending" })) as never);
    await k.db.insert(s.reminders).values(Array.from({ length: 25 }, (_, i) => ({ title: `Gecikmiş ${i}`, amount: 5, dueDate: k.dun, anchorDate: k.dun, repeat: "none", branchId: "tuzla" })) as never);
    // Kişisel hatırlatıcının günü takvim günüdür (iş günü değil)
    const takvim = todayTR();
    const hatirlatici = (title: string, dueDate: string, dueTime: string | null = null) => ({ userId: k.ids.t, title, dueDate, anchorDate: dueDate, dueTime, createdByName: "x" });
    await k.db.insert(s.userReminders).values([...Array.from({ length: 18 }, (_, i) => hatirlatici(`Dün ${i}`, addDays(takvim, -1))), hatirlatici("Saatsiz", takvim), hatirlatici("Akşam", takvim, "23:59")]);
    const { loadPanelNotifications } = await import("../src/server/actions/notifications");
    const gercek = await k.kisiyle("t", {}, async () => (await loadPanelNotifications()).length);
    assert.ok(gercek > 20, `olumlu denetim: ${gercek}`);
    for (const input of [{}, { limit: 1 }]) {
      const r = sonucOf(await u.kisi("t", [[{ name: "bekleyen_isler", input }]]), "bekleyen_isler");
      assert.equal(r.toplam, gercek);
      assert.equal(r.basliklar.reduce((a: number, b: { adet: number }) => a + b.adet, 0), gercek);
      assert.equal("sayilan" in r, false);
      assert.deepEqual(r.hatirlaticilarim, { adet: 20, gecikmis: 18, bugun: 2, saatler: ["23:59"] });
    }
    await k.db.delete(s.userReminders);
  });

  test("ay_ozeti: hesaplanamayan mal maliyeti sıfır diye verilmez, nedeni yazılır", async () => {
    const r = sonucOf(await u.kisi("t", [[{ name: "ay_ozeti", input: { ay: k.ay } }]]), "ay_ozeti");
    assert.ok(r.ciroKdvHaric > 0, "olumlu denetim");
    assert.deepEqual([r.malMaliyeti, r.malMaliyetiOraniYuzde], [null, null]);
    assert.match(r.malMaliyetiNotu, /hesaplanamadı/);
  });
});
