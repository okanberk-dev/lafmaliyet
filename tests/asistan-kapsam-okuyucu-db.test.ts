// Asistanın okuyucuları şubelerle sınırlı yöneticide (docs/ROLLER.md › Şubelerle sınırlı yönetici), gerçek Postgres'te. Asistan ona
// bugün KAPALI; kilitler (uçtaki kişi denetimi ve okuyucuların `tamYonetici`si) gevşetilmedi. Bu dosya kilidi atlayan bir düzenle
// kapının arkasını sınar: istek bütün şubeleri gören bir oturumla açılır, tutucudaki kişi sınırlıdır (kilit oturuma bakar, kapı ve
// kıskaç tutucuya); oturumu kendisi okuyan üç okuyucu (Bugün, bekleyen işler, stok) sınırlı oturumla ve kilitsiz eşiyle koşar.
// - fark: öbür şubelerin satırları değişince ve silinince yanıt BAYT BAYT aynı;
// - ücret: kendi şubesindeki bir çalışanın ücreti, avansı, maaş hatırlatıcısı ve kasadan ödemesi değişince de yanıt aynı;
// - öbür şubenin adı, kimliği ve ilk harfleri ile var olmayan ad aynı cümleyi alır; kapalı araç iki dilde reddedilir.
// Çalıştırma: YONETICI_KAPSAMI_TEST_DATABASE_URL=… npx tsx --test tests/asistan-kapsam-okuyucu-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, mock, test } from "node:test";

import { and, eq, inArray, sql } from "drizzle-orm";

import { SINIRLI_ARACLAR } from "../src/lib/assistant/arac-kapsami";
import { sinirMetin } from "../src/lib/assistant/sinir-metin";
import { KUME_ONEKI } from "../src/lib/branches";
import type { Dil } from "../src/lib/dil";
import { addDays } from "../src/lib/reminders";
import { KAPSAM_METINLERI, type KapsamKisisi } from "../src/lib/yonetici-kapsami";
import { scriptedMessage, scriptedStream } from "../src/server/ai/assistant/scripted";
import type { AssistantTool } from "../src/server/ai/assistant/tool-adapter";
import * as s from "../src/server/db/schema";
import { AD, type Kisi, SUBELER, type Sube, type Supurme, supurmeKur } from "./helpers/panel-supurmesi";

const SUNUCU = process.env.YONETICI_KAPSAMI_TEST_DATABASE_URL;

const BUTUN: KapsamKisisi = { role: "admin", subeKapsami: ["tuzla", "marina", "online"], anaIsletme: true };
const IKI: KapsamKisisi = { role: "admin", subeKapsami: ["tuzla", "marina"], anaIsletme: false };
const TEK: KapsamKisisi = { role: "admin", subeKapsami: ["tuzla"], anaIsletme: false };
const MAGAZA: KapsamKisisi = { role: "admin", subeKapsami: ["nairobi"], anaIsletme: false };
/** Aynı kapsamın oturumu olan kişi (oturumu kendisi okuyan okuyucular için) */
const OTURUM = new Map<KapsamKisisi, Kisi>([[BUTUN, "n"], [TEK, "t"], [MAGAZA, "l"]]);

/** Her şubenin çalışanı: adı kalemlerin izinden ("IZ-tuzla") ayrı olsun ki eleme yalnız ücreti düşürsün */
const CALISAN: Record<Sube, string> = { tuzla: "Selin Korkmaz", marina: "Berk Aydın", nairobi: "Wanjiku Otieno", mombasa: "Amina Juma" };

describe("asistanın okuyucuları şubelerle sınırlı yöneticide", { skip: !SUNUCU && "YONETICI_KAPSAMI_TEST_DATABASE_URL yok" }, () => {
  let k: Supurme;
  let simdi: Date;
  let kilitli: readonly AssistantTool[];
  let kilitsiz: readonly AssistantTool[];
  let calistir: typeof import("../src/server/ai/assistant/tool-adapter").runToolUse;

  before(async () => {
    assert.ok(SUNUCU, "sunucu");
    k = await supurmeKur(SUNUCU, `lm_asistan_okuyucu_${process.pid}`);
    const require = createRequire(import.meta.url);
    const p = require.resolve("next/server");
    require.cache[p] = { id: p, filename: p, loaded: true, exports: { ...require("next/server"), connection: async () => {}, after: () => {} } } as unknown as NodeJS.Module;
    // Saat durur: "3 saat önce" gibi sözler iki okuma arasında değişmesin
    simdi = new Date();
    mock.timers.enable({ apis: ["Date"], now: simdi });
    const { TOOLS } = await import("../src/server/mcp/tools");
    const { allAssistantTools } = await import("../src/server/ai/assistant/tool-defs");
    const reads = await import("../src/server/assistant-reads");
    const { loadPanelNotifications } = await import("../src/server/actions/notifications");
    const kapsam = await import("../src/server/branch-scope");
    const { listBranches } = await import("../src/server/branches");
    ({ runToolUse: calistir } = await import("../src/server/ai/assistant/tool-adapter"));
    const bos = { unlinkedProducts: async () => [], plan: async () => assert.fail("kart"), context: async () => assert.fail("bağlam") };
    const kur = (ek: object) => allAssistantTools(TOOLS as never, { ...bos, ...reads.assistantReads, ...ek } as never);
    const ben = async () => (await k.dal.getCurrentUser())!;
    kilitli = kur({});
    kilitsiz = kur({
      today: async () => reads.todayFor(await ben()),
      pending: async () => reads.pendingFor(await ben(), loadPanelNotifications),
      stockAccess: async () => ({ audience: "admin", lock: await kapsam.staffBranchLock(), scope: await kapsam.currentBranchScope(), branches: await listBranches(), magazaStogu: true }),
    });

    // Vade ileride: gece yarısı ile iş gününün başı arasında (00:00–05:00) ödemelerin takvim günü iş gününden bir gün ileridedir
    const vade = addDays(k.bugun, 3);
    const sayimAyi = addDays(`${k.ay}-01`, -1).slice(0, 7);
    for (const b of SUBELER) {
      await k.db.update(s.staff).set({ name: CALISAN[b] }).where(eq(s.staff.branchId, b));
      const [maas] = await k.db.insert(s.expenseCategories).values({ name: `Yol desteği ${b}`, section: "personel", sortOrder: 60 }).returning({ id: s.expenseCategories.id });
      for (const x of [
        { kind: "teslim" as const, store: CALISAN[b].split(" ")[0], description: null },
        { kind: "harcama" as const, store: null, description: "haftalık avans" },
        { kind: "harcama" as const, store: null, description: `kategorili ${maas.id}` },
        { kind: "harcama" as const, store: CALISAN[b], description: "kurye", docType: "fatura" as const },
      ]) {
        const [c] = await k.db.insert(s.cashOuts).values({ branchId: b, date: k.dun, amount: 17_002, createdByName: "x", ...x }).returning({ id: s.cashOuts.id });
        if (x.description?.startsWith("kategorili")) await k.db.insert(s.expenseEntries).values({ date: k.dun, categoryId: maas.id, description: "yol", amount: 17_002, branchId: b, cashOutId: c.id, createdBy: "x" });
      }
      // Olağan satır: elemeden sonra da görünmeli
      await k.db.insert(s.cashOuts).values({ branchId: b, date: k.dun, amount: 211, kind: "harcama", store: "Köşe Market", description: "süt", docType: "fatura", createdByName: "x" });
      if (b !== "nairobi" && b !== "mombasa")
        for (const [title, kind] of [["Aralık ödemesi", "maas"], [`${CALISAN[b].split(" ")[0]}'e ödenecek`, "diger"], ["SGK prim ödemesi", "vergi"]] as const)
          // Biri gecikmiş: Bugün'ün Ödemeler satırı geciken ve bugünkü ödemeyi adıyla anar
          for (const gun of kind === "maas" ? [vade, k.dun] : [vade]) await k.db.insert(s.reminders).values({ title, kind, amount: 17_002, dueDate: gun, anchorDate: gun, repeat: "monthly", branchId: b });
    }
    // Sürekli stok açık: Eldeki stok'un miktarı ve değeri okunsun
    for (const branchId of ["tuzla", "marina"]) await k.db.insert(s.stockLedgerPeriods).values({ branchId, openingCountMonth: sayimAyi, startsOn: `${k.ay}-01`, status: "acik", createdBy: "x" });
    // Tohumun Z özeti eksik alanlı: gün sonu okuyucusu şemaya uymayanı "gelmedi" sayar
    const Z = { zNo: 41, receipts: 321, zTotal: 98_765, cash: 60_000, card: 38_765, mealCard: 0, online: 0, other: 0, offRevenue: 0, discounts: 0, openingCash: 500, cashOut: 17_002, countedCash: 43_000, handedOver: 498, cashDiff: 0 };
    for (const b of ["tuzla", "marina"]) await k.db.update(s.posDayReports).set({ z: sql`${s.posDayReports.z} || ${JSON.stringify(Z)}::jsonb` }).where(eq(s.posDayReports.branchId, b));
    // Panel hesaplarının adları da elenir: tohumun adları kayıt izlerini ("IZ-tuzla ödeme") düşürmesin
    await k.db.update(s.users).set({ name: sql`'Hesapsahibi' || ${s.users.id}` });
    // Yabancı para birimli şubeye fatura ve hatırlatıcı yazılamaz (P3)
    await k.db.delete(s.invoices).where(inArray(s.invoices.branchId, ["nairobi", "mombasa"]));
    await k.db.delete(s.reminders).where(inArray(s.reminders.branchId, ["nairobi", "mombasa"]));
    await k.db.insert(s.invoices).values({ date: k.dun, supplier: CALISAN.tuzla, description: "kurye", invoiceNo: "K-1", category: "Hammadde & İçecek", amount: 17_002, payable: 17_002, unpaid: true, dueDate: vade, branchId: "tuzla" });
    // İşletme geneli kayıtlar
    await k.db.insert(s.reminders).values({ title: "IZ-GENEL ödeme", amount: 70, dueDate: k.bugun, anchorDate: k.bugun, repeat: "monthly" });
    await k.db.insert(s.fixedExpenses).values({ name: "IZ-GENEL sabit", section: "genel", amount: 25, sortOrder: 90 });
  });
  after(async () => {
    mock.timers.reset();
    await k?.kapat();
  });

  /**
   * Kişisi değişmeyen tutucu: sınırsız oturum okununca uygulama kişiyi tutucudan siler (doğrusu bu; src/server/auth/dal.ts), düzen
   * silmeyi yutar ki okuma kilidi geçsin, kapı ve kıskaç sınırlı kişiyi görsün
   */
  const sabit = (kisi: KapsamKisisi) => ({
    get kisi() {
      return kisi;
    },
    set kisi(_) {},
  });

  /** Kilidi atlayan düzen: kapıdan (runToolUse) geçen tek çağrı. Oturumu kendisi okuyan araçlar sınırlı oturumla, öbürleri tutucudaki kişiyle */
  const OTURUMLU = ["bugun_ozeti", "bekleyen_isler"];
  const cagir = async (kisi: KapsamKisisi | null, ad: string, girdi: Record<string, unknown> = {}, dil: Dil = "tr") => {
    const hatalar: unknown[] = [];
    const is = async () => {
      // Uçtaki gibi: oturum araçlardan önce okunur (kapsamlı oturum kişiyi tutucuya yazar)
      await k.dal.getCurrentUser();
      const r = await calistir(kisi && OTURUMLU.includes(ad) ? kilitsiz : kilitli, { id: "t", name: ad, input: girdi }, { ctx: { base: "", now: simdi, dil, user: { id: k.ids.genel, role: "admin" } } as never, maxChars: 400_000, timeoutMs: 60_000, onError: (_a, e) => hatalar.push(e) });
      return { hata: r.is_error === true, metin: r.content as string };
    };
    const r = !kisi ? await k.kisiyle("genel", {}, is) : OTURUMLU.includes(ad) ? await k.kisiyle(OTURUM.get(kisi)!, {}, is) : await k.kisiyle("genel", {}, () => k.tutucu.kisiDeposu.run(sabit(kisi), is));
    if (hatalar.length) throw hatalar[0];
    return r;
  };

  const izsiz = (metin: string, gorur: readonly string[], ne: string) => {
    assert.ok(!gorur.includes("genel") ? !/IZ-GENEL/i.test(metin) : true, `${ne}: işletme geneli`);
    for (const b of SUBELER)
      if (!gorur.includes(b)) assert.doesNotMatch(metin, new RegExp(`.{0,60}(?:iz-${b}|"${b}"|\\b${AD[b]}\\b|${CALISAN[b].split(" ")[0]}).{0,40}`, "i"), ne);
    assert.ok(!metin.includes(KUME_ONEKI), `${ne}: küme belirteci`);
    assert.doesNotMatch(metin, /.{0,80}17[.]?002.{0,20}/, `${ne}: bir kişinin ücreti`);
    assert.doesNotMatch(metin, /urun_karliligi|islem_rehberi|panel_rehberi|tedarikci_ozeti|komisyon_kanallari/, `${ne}: kapalı araca yönlendirme`);
  };

  /** Araç, girdi ve olumlu denetim (Tuzla'nın verisi görünmeli: boş yanıt sınamayı geçirmesin) */
  const OKUMALAR: [string, () => Record<string, unknown>, RegExp][] = [
    ["ay_ozeti", () => ({ ay: k.ay }), /"ciroKdvDahil":\d/],
    ["ay_ozeti", () => ({ yil: Number(k.ay.slice(0, 4)) }), /"ciroKdvHaric":[1-9]/],
    ["odemeler", () => ({}), /iz-tuzla/i],
    ["odemeler", () => ({ aralik: "hafta", kaynak: "hatirlatici" }), /iz-tuzla ödeme/i],
    ["odemeler", () => ({ gorunum: "sube" }), /iz-tuzla/i],
    ["kasa_raporlari", () => ({ baslangic: k.dun, bitis: k.dun }), /"kasaFarki":-7/],
    ["zayi_ikram", () => ({ gun: k.dun }), /iz-tuzla zayi/i],
    ["zayi_ikram", () => ({ ay: k.ay }), /iz-tuzla zayi/i],
    ["karaoke_ozeti", () => ({ ay: k.ay }), /kapsam/],
    ["gun_sonu", () => ({ baslangic: k.dun, sube: "Tuzla" }), /98765/],
    ["gunluk_satislar", () => ({ baslangic: k.dun, sube: "Tuzla" }), /iz-tuzla kasa ürünü/i],
    ["asilpos_durumu", () => ({}), /Tuzla/],
    ["menu_durumu", () => ({}), /satistaUrun/],
    ["vardiya", () => ({}), /iz-tuzla/i],
    ["vardiya", () => ({ hafta: true }), /iz-tuzla/i],
    ["stok_tahmini", () => ({ sube: "Tuzla", hepsi: true }), /Deneme hammadde/],
    ["stok_durumu", () => ({ sube: "Tuzla", hepsi: true }), /Deneme hammadde/],
    ["stok_donemi", () => ({ sube: "Tuzla" }), /Tuzla/],
    ["stok_hareketleri", () => ({ sube: "Tuzla" }), /Transfer/],
    ["kasadan_cikanlar", () => ({ baslangic: k.dun }), /"tutar":211/],
    ["gunluk_ciro_kiyas", () => ({ baslangic: k.dun }), /Tuzla/],
    ["bugun_ozeti", () => ({}), /baslik/],
    ["bekleyen_isler", () => ({}), /"adet":[1-9]/],
  ];
  const kisiler = (ad: string): [KapsamKisisi, string[]][] => (OTURUMLU.includes(ad) ? [[BUTUN, ["tuzla", "marina", "genel"]], [TEK, ["tuzla"]]] : [[BUTUN, ["tuzla", "marina", "genel"]], [IKI, ["tuzla", "marina"]], [TEK, ["tuzla"]]]);
  /** Bütün okumalar bütün kişilerle (kişi, araç, girdi → bayt) */
  const hepsi = async (secilen: (kisi: KapsamKisisi) => boolean = () => true) => {
    const out = new Map<string, string>();
    for (const [ad, girdi] of OKUMALAR)
      for (const [kisi] of kisiler(ad)) if (secilen(kisi)) out.set(`${kisi.subeKapsami!.join("+")} ${ad} ${JSON.stringify(girdi())}`, (await cagir(kisi, ad, girdi())).metin);
    return out;
  };
  const ayni = (a: Map<string, string>, b: Map<string, string>, ne: string) => {
    for (const [ad, metin] of a) assert.equal(b.get(ad), metin, `${ne}: ${ad}`);
  };

  test("her açık okuyucu listede sınanıyor; yanıt kişinin şubelerinin: olumlu denetim, öbür şubenin izi, ücret ve küme belirteci yok", async () => {
    const yazili = kilitli.map((a) => a.name).filter((a) => SINIRLI_ARACLAR.has(a));
    const { OP_ARACLARI } = await import("../src/lib/assistant/op-specs").then((m) => ({ OP_ARACLARI: new Set<string>(m.OP_NAMES) }));
    assert.deepEqual(yazili.filter((a) => !OP_ARACLARI.has(a) && !OKUMALAR.some(([x]) => x === a)), []);
    for (const [ad, girdi, olumlu] of OKUMALAR)
      for (const [kisi, gorur] of kisiler(ad)) {
        const ne = `${ad} ${JSON.stringify(girdi())} ${kisi.subeKapsami!.join("+")}`;
        const r = await cagir(kisi, ad, girdi());
        assert.equal(r.hata, false, `${ne}: ${r.metin.slice(0, 300)}`);
        assert.match(r.metin, olumlu, `${ne}: olumlu denetim`);
        izsiz(r.metin, gorur, ne);
      }
  });

  test("mağazası olan: kendi mağazası okunur ya da kapalı metni gelir; kafelerin izi yok, ortak menü açılmaz", async () => {
    for (const [ad, girdi] of OKUMALAR) {
      const g = girdi();
      if (g.sube) g.sube = "Nairobi";
      const r = await cagir(MAGAZA, ad, g);
      izsiz(r.metin, ["nairobi"], `${ad} mağaza`);
      if (ad === "menu_durumu") assert.ok(r.hata && !/tukendi|Latte/i.test(r.metin), r.metin);
    }
    assert.match((await cagir(MAGAZA, "vardiya")).metin, /iz-nairobi/i);
  });

  // ---------------------------------------------------------------- Ret

  test("öbür şubenin adı, kimliği ve ilk harfleri ile var olmayan ad aynı yanıtı alır (iki dilde)", async () => {
    for (const [ad, girdi] of OKUMALAR) {
      const arac = kilitli.find((a) => a.name === ad)!;
      if (!arac.inputSchema.safeParse({ ...girdi(), sube: "Tuzla" }).success) continue;
      for (const [kisi] of kisiler(ad))
        for (const dil of ["tr", "en"] as const) {
          const obur = ["Nairobi", "nairobi", "Nai", "Mombasa", "mombasa", `${KUME_ONEKI}nairobi`, ...(kisi === TEK ? ["Marina", "marina", "Mar"] : [])];
          for (const sube of ["Olmayan", ...obur]) assert.deepEqual(await cagir(kisi, ad, { ...girdi(), sube }, dil), { hata: true, metin: KAPSAM_METINLERI(dil).SECIM }, `${ad} ${sube} ${dil}`);
        }
    }
  });

  test("kapalı araç ve bütün işletmenin rakamı iki dilde reddedilir; metinde şube adı, tutar ve sayı yok", async () => {
    for (const kisi of [BUTUN, IKI, TEK])
      for (const dil of ["tr", "en"] as const) {
        for (const a of kilitli.filter((x) => !SINIRLI_ARACLAR.has(x.name)))
          assert.deepEqual(await cagir(kisi, a.name, {}, dil), { hata: true, metin: a.kapsam === "isletme" ? sinirMetin(dil).isletme : sinirMetin(dil).kapali }, a.name);
        for (const girdi of [{ nakitPlani: true }, { nakitPlani: true, sube: "Tuzla" }, { gorunum: "firma" }]) assert.deepEqual(await cagir(kisi, "odemeler", girdi, dil), { hata: true, metin: sinirMetin(dil).isletme }, JSON.stringify(girdi));
      }
    assert.match((await cagir(null, "odemeler", { nakitPlani: true })).metin, /"nakitPlani":\{/, "olumlu denetim");
  });

  test("odemeler: işletme geneli bloğu ve kişisel kalem yok, toplam da onlarsız; bütün şubeleri gören yönetici hepsini görür", async () => {
    const tek = JSON.parse((await cagir(TEK, "odemeler", { sube: "Tuzla" })).metin);
    assert.equal(tek.isletmeGeneli, undefined);
    assert.deepEqual(tek.kalemler.map((x: { baslik: string }) => x.baslik).sort(), ["IZ-tuzla firma", "IZ-tuzla ödeme"]);
    assert.equal(tek.ozet["45gun"].toplam, tek.kalemler.reduce((a: number, x: { tutar: number }) => a + x.tutar, 0));
    assert.match(tek.not, /yoktur/);
    const genel = JSON.parse((await cagir(null, "odemeler", { sube: "Tuzla" })).metin);
    assert.ok(genel.isletmeGeneli && genel.not === undefined);
    // Kişiye bağlı hatırlatıcının satırı kalır, tutarı yalnız panelde
    assert.ok(genel.kalemler.filter((x: { tutar: number | null; tutarPanelde?: boolean }) => x.tutar === 17_002 || x.tutarPanelde).length >= 4, "olumlu denetim");
  });

  test("kasadan çıkanlar: faturası gelmeyen alımlar ve toplamlar kişinin şubelerinin, kişisel satır toplamda da yok", async () => {
    const oku = async (kisi: KapsamKisisi | null, girdi: Record<string, unknown> = {}) => JSON.parse((await cagir(kisi, "kasadan_cikanlar", { baslangic: k.dun, ...girdi })).metin);
    const fatura = (v: { faturasiGelmeyen: { adet: number; tutar: number } }) => [v.faturasiGelmeyen.adet, v.faturasiGelmeyen.tutar];
    // Havuz bütün işletmenindir: mağazaların ve öbür kafenin alımı da okunur, kişiye inmez
    assert.deepEqual(fatura(await oku(TEK)), [1, 211]);
    assert.deepEqual(fatura(await oku(TEK, { sube: "Tuzla" })), [1, 211]);
    for (const kisi of [IKI, BUTUN]) assert.deepEqual(fatura(await oku(kisi)), [2, 422]);
    assert.deepEqual(fatura(await oku(IKI, { sube: "Marina" })), [1, 211]);
    // Bütün şubeleri görende çalışana kesilen fatura gelmiş sayılır (Tuzla'nın ücret satırı); Marina'nınki bekler
    assert.deepEqual(fatura(await oku(null)), [3, 422 + 17_002], "olumlu denetim");
    assert.deepEqual((await oku(TEK)).toplam, { adet: 2, tutar: 216 });
    assert.deepEqual((await oku(TEK)).harcama, { adet: 1, tutar: 211 });
    // Okuyucunun kendisi: araç yanlış kimlik verse de öbür şube okunmaz
    const { assistantReads: r } = await import("../src/server/assistant-reads");
    const kisiyle = (kisi: KapsamKisisi, is: () => Promise<unknown>) => k.kisiyle("genel", {}, () => k.tutucu.kisiDeposu.run(sabit(kisi), is));
    assert.deepEqual(await kisiyle(TEK, () => r.cashOutInvoices(null)), [{ date: k.dun, branchId: "tuzla", amount: 211 }]);
    const kimlikli: Record<string, (b: string) => Promise<unknown>> = {
      dayEnd: (b) => r.dayEnd(k.dun, b),
      zTotals: (b) => r.zTotals([k.dun], b),
      dailySales: (b) => r.dailySales(k.dun, k.dun, b),
      asilposCard: (b) => r.asilposCard(b),
      shiftsOn: (b) => r.shiftsOn(k.dun, b),
      shiftWeek: (b) => r.shiftWeek({ id: b, name: b }, k.dun),
      stock: (b) => r.stock(b),
      magazaAzKalan: (b) => r.magazaAzKalan!(b),
      ledger: (b) => r.ledger(b, { seal: false }),
      recentEntries: (b) => r.recentEntries(b, { withAmount: true, limit: 5 }),
      cashOuts: (b) => r.cashOuts(k.dun, k.dun, b),
      cashOutInvoices: (b) => r.cashOutInvoices(b),
    };
    for (const [ad, oku] of Object.entries(kimlikli)) {
      await assert.rejects(kisiyle(TEK, () => oku("marina")), (e: Error) => e.message === KAPSAM_METINLERI.tr.KAYIT, ad);
      await kisiyle(TEK, () => oku("tuzla"));
      await k.kisiyle("genel", {}, () => oku("marina"));
    }
  });

  test("şubesiz hesabın adını taşıyan ve işletme geneli ücretle aynı adlı kalem de düşer: kural bütün şubeleri gören yöneticininkinden gevşek değil", async () => {
    const vade = addDays(k.bugun, 3);
    const TUTAR = 17_002;
    const [hesap] = await k.db.insert(s.users).values({ name: "Ferhat Aksoy", email: "ferhat@ornek.com", role: "admin", passwordHash: "x" }).returning({ id: s.users.id });
    const [gider] = await k.db.insert(s.fixedExpenses).values({ name: "Depo ekibi", section: "personel", amount: TUTAR, sortOrder: 91 }).returning({ id: s.fixedExpenses.id });
    const eklenen = await k.db
      .insert(s.reminders)
      .values((["Ferhat", "Depo ekibi", "Zemin cilası"] as const).map((title, i) => ({ title, kind: "odeme" as const, amount: i < 2 ? TUTAR : 313, dueDate: vade, anchorDate: vade, repeat: "none" as const, branchId: "tuzla" })))
      .returning({ id: s.reminders.id });
    const [cikan] = await k.db.insert(s.cashOuts).values({ branchId: "tuzla", date: k.dun, kind: "harcama", amount: TUTAR, description: "Ferhat", createdByName: "x" }).returning({ id: s.cashOuts.id });
    try {
      for (const kisi of [BUTUN, IKI, TEK]) {
        const ne = kisi.subeKapsami!.join("+");
        const odeme = (await cagir(kisi, "odemeler")).metin;
        assert.match(odeme, /Zemin cilası/, `${ne}: olumlu denetim`);
        assert.doesNotMatch(odeme, /Ferhat|Depo ekibi|17[.]?002|Kişiye ödenen/, ne);
        assert.doesNotMatch((await cagir(kisi, "kasadan_cikanlar", { baslangic: k.dun })).metin, /Ferhat|17[.]?002/, ne);
      }
      // Bütün şubeleri görende satır kalır, tutarı yalnız panelde
      const genel = JSON.parse((await cagir(null, "odemeler", { sube: "Tuzla" })).metin) as { kalemler: { baslik: string; tutar: number | null; tutarPanelde?: boolean }[] };
      for (const ad of ["Ferhat", "Depo ekibi"]) assert.deepEqual(genel.kalemler.filter((x) => x.baslik === ad).map((x) => [x.tutar, x.tutarPanelde]), [[null, true]], ad);
    } finally {
      await k.db.delete(s.cashOuts).where(eq(s.cashOuts.id, cikan.id));
      await k.db.delete(s.reminders).where(inArray(s.reminders.id, eklenen.map((r) => r.id)));
      await k.db.delete(s.fixedExpenses).where(eq(s.fixedExpenses.id, gider.id));
      await k.db.delete(s.users).where(eq(s.users.id, hesap.id));
    }
  });

  test("vardiya kartı: part-time ücretinin farkı, ücreti anan uyarı ve kimin part-time olduğu yok; bütün şubeleri gören yöneticide var", async () => {
    const { planOp } = await import("../src/server/assistant-ops/plan");
    await k.db.insert(s.staff).values([
      { branchId: "tuzla", name: "Kemal Usta", kind: "part_time", dailyWage: 17_002, personRef: "n:kemal usta", startMonth: "2026-01" },
      { branchId: "tuzla", name: "Nermin Kaya", kind: "full_time", netSalary: 17_002, personRef: "n:nermin kaya", startMonth: "2026-01" },
    ]);
    // İleri bir gün ve geçmiş bir gün (geçmiş günün uyarısı ücreti anar); ikisi de o haftanın planında
    const GUNLER = [addDays(k.bugun, 3), addDays(k.bugun, -2)];
    for (const ad of ["Kemal Usta", "Nermin Kaya"]) for (const date of GUNLER) await k.db.insert(s.shifts).values({ date, branchId: "tuzla", personRef: `n:${ad.toLocaleLowerCase("tr")}`, personName: ad, kind: "work", startMin: 600, endMin: 900 });
    const ben = { id: k.ids.genel, name: "Deneme genel", role: "admin" as const };
    const kart = (kisi: KapsamKisisi | null, [arac, girdi]: readonly ["vardiya_hucre_yaz" | "vardiya_hafta_yaz" | "personel_ucret_degistir", unknown]) => k.kisiyle("genel", {}, () => k.tutucu.kisiDeposu.run(kisi ? sabit(kisi) : { okundu: true }, () => planOp(ben as never, arac, girdi, { scope: "tuzla", now: simdi })));
    for (const [gun, arac] of GUNLER.flatMap((g) => [[g, "vardiya_hucre_yaz"], [g, "vardiya_hafta_yaz"]] as const)) {
      const bir = (kisi: string) => ({ kisi, gunler: [{ gun, metin: "izin" }] });
      const girdi = (kisi: string) => [arac, arac === "vardiya_hucre_yaz" ? bir(kisi) : { kisiler: [bir(kisi)] }] as const;
      const genel = await kart(null, girdi("Kemal Usta"));
      assert.ok((genel.money ?? []).length > 0, "olumlu denetim");
      const duz = (c: Awaited<ReturnType<typeof kart>>, ad: string) => JSON.stringify({ ...c, id: 0, expiresAt: 0 }).replaceAll(ad, "KİŞİ").replaceAll(ad.toLocaleLowerCase("tr"), "KİŞİ");
      const [yari, tam] = [await kart(TEK, girdi("Kemal Usta")), await kart(TEK, girdi("Nermin Kaya"))];
      assert.deepEqual([yari.money, tam.money], [[], []]);
      assert.equal(duz(yari, "Kemal Usta"), duz(tam, "Nermin Kaya"), "part-time ile tam zamanlının kartı aynı");
      assert.doesNotMatch(JSON.stringify([yari, tam]), /part-time|ücret|17[.]?002/i);
    }
    // İkinci kat: ona kapalı ücret kartı bir gün açılsa da eski ücret kartta görünmez (kapı aracı baştan reddeder)
    const ucret = ["personel_ucret_degistir", { kisi: "Nermin Kaya", netMaas: 18_000, kapsam: "bu_aydan_itibaren" }] as const;
    assert.match(JSON.stringify(await kart(null, ucret)), /17[.]?002/, "olumlu denetim");
    assert.doesNotMatch(JSON.stringify(await kart(TEK, ucret)), /17[.]?002/);
  });

  // ---------------------------------------------------------------- Uçtan uca: söz dinleyen model

  test("bütün şubeleri gören yönetici ile müdür: ucun tutucusunda canlı kurulum araçların hepsini, asıl istemi ve bağlamı verir; araç reddedilmez", async () => {
    const { liveAssistantDeps } = await import("../src/server/ai/assistant/service");
    const { ASSISTANT_TOOLS, MANAGER_TOOLS } = await import("../src/server/ai/assistant/tools");
    const { sistemIstemi } = await import("../src/server/ai/assistant/prompt");
    const eski = process.env.ANTHROPIC_API_KEY;
    process.env.ANTHROPIC_API_KEY = "sahte-anahtar-istek-gitmez";
    try {
      for (const [kisi, rol, araclar, marka] of [["genel", "admin", ASSISTANT_TOOLS, "laffogato"], ["mudur", "manager", MANAGER_TOOLS, "laffogato"], ["magazaMuduru", "manager", MANAGER_TOOLS, "asil"]] as const)
        await k.kisiyle(kisi, {}, async () => {
          // Uçtaki sıra: kişi kendi tutucusuyla, sonra kurulum rotanın tutucusuyla okur
          const me = await liveAssistantDeps.user();
          assert.equal(me?.role, rol, kisi);
          const kurulum = await liveAssistantDeps.setup(undefined, me!);
          assert.equal(kurulum.tools, araclar, `${kisi}: listenin kendisi`);
          assert.equal(kurulum.system, sistemIstemi(rol, kisi === "magazaMuduru" ? "en" : "tr", marka), kisi);
          assert.match(kurulum.context, /^Açık ekranın şubesi: .*işletme genelidir/m, kisi);
          const r = JSON.stringify(await kurulum.scoped(() => calistir(araclar, { id: "t", name: "stok_durumu", input: { sube: kisi === "magazaMuduru" ? "Nairobi" : "Marina" } }, { ctx: { ...kurulum.toolCtx, user: me } as never, timeoutMs: 60_000, onError: () => {} })));
          for (const ret of Object.values(sinirMetin.tr).concat(Object.values(sinirMetin.en))) assert.ok(!r.includes(ret), `${kisi}: ${r.slice(0, 200)}`);
        });
    } finally {
      if (eski === undefined) delete process.env.ANTHROPIC_API_KEY;
      else process.env.ANTHROPIC_API_KEY = eski;
    }
  });

  test("istek: modele yalnız açık araçlar gider, hafıza gitmez; model kapalı aracı ve öbür şubeyi istese de yalnız ret alır", async () => {
    const { handleAssistantPost } = await import("../src/server/ai/assistant/handler");
    const { liveAssistantDeps } = await import("../src/server/ai/assistant/service");
    await k.db.insert(s.assistantPrefs).values({ userId: k.ids.n, key: "kira", value: "Marina'nın kirası GIZLI-NOT" });
    const { SINIRLI_ISTEM } = await import("../src/server/ai/assistant/sinirli-istem");
    const istekler: { system: { text: string }[]; tools: { name: string }[]; messages: unknown }[] = [];
    const isteklenen = [
      { type: "tool_use", id: "a", name: "odemeler", input: { nakitPlani: true } },
      { type: "tool_use", id: "b", name: "urun_karliligi", input: {} },
      { type: "tool_use", id: "c", name: "kasa_raporlari", input: { baslangic: k.dun, bitis: k.dun, sube: "Nairobi" } },
      { type: "tool_use", id: "d", name: "kasa_raporlari", input: { baslangic: k.dun, bitis: k.dun } },
    ];
    const POST = k.tutucu.kapsamliRota((r: Request) =>
      handleAssistantPost(r, {
        ...liveAssistantDeps,
        enabled: () => true,
        // Yalnız kilit atlanır: kapsam, araç listesi ve istem canlı kurulumun
        user: async () => ({ id: (await k.dal.getCurrentUser())!.id, role: "admin" }),
        status: async () => ({ state: "on", usedToday: 0, cap: 10 }),
        start: async () => 1,
        finish: async () => {},
        setup: async (page, me) => ({
          ...(await liveAssistantDeps.setup(page, me)),
          client: { beta: { messages: { stream: (p: never) => (istekler.push(JSON.parse(JSON.stringify(p))), scriptedStream(istekler.length === 1 ? scriptedMessage({ content: isteklenen as never, stop_reason: "tool_use" }) : scriptedMessage({ content: [{ type: "text", text: "Tamam.", citations: null }] as never, stop_reason: "end_turn" }))) } } } as never,
        }),
      }),
    );
    const eski = process.env.ANTHROPIC_API_KEY;
    process.env.ANTHROPIC_API_KEY = "sahte-anahtar-istek-gitmez";
    try {
      await k.kisiyle("n", {}, async () => {
        const res = await POST(new Request("https://panel.ornek.com/api/asistan", { method: "POST", headers: { origin: "https://panel.ornek.com", host: "panel.ornek.com", "content-type": "application/json" }, body: JSON.stringify({ message: "Nakit planı ne diyor?", history: [] }) }));
        assert.equal(res.status, 200);
        assert.match(await res.text(), /Tamam/);
      });
    } finally {
      if (eski === undefined) delete process.env.ANTHROPIC_API_KEY;
      else process.env.ANTHROPIC_API_KEY = eski;
    }
    assert.equal(istekler.length, 2);
    assert.deepEqual(istekler[0].tools.map((t) => t.name).filter((a) => !SINIRLI_ARACLAR.has(a)), []);
    assert.ok(istekler[0].tools.length > 15);
    // Sabit istem ve tanımlar adsız; kişinin kendi şubeleri yalnız değişken bağlamda, öbür şube hiçbir yerde
    for (const i of istekler) {
      assert.equal(i.system[0].text, SINIRLI_ISTEM);
      assert.doesNotMatch(JSON.stringify([i.system[0], i.tools]), /Tuzla|Marina|Nairobi|Mombasa/);
      assert.match(i.system[1].text, /^Bu hesabın şubeleri: Tuzla, Marina, .*Açık ekranın şubesi: Tümü\./m);
      assert.doesNotMatch(JSON.stringify(i.system), /Nairobi|Mombasa/);
    }
    assert.doesNotMatch(JSON.stringify(istekler), /GIZLI-NOT/);
    const sonuc = Object.fromEntries((istekler[1].messages as { content: unknown }[]).flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((b) => b.type === "tool_result").map((b) => [b.tool_use_id, b.content]));
    assert.equal(sonuc.a, sinirMetin.tr.isletme);
    assert.equal(sonuc.b, sinirMetin.tr.kapali);
    assert.equal(sonuc.c, KAPSAM_METINLERI.tr.SECIM);
    assert.match(JSON.stringify(sonuc.d), /kasaFarki/);
    izsiz(JSON.stringify(sonuc), ["tuzla", "marina"], "tool_result");
  });

  // ---------------------------------------------------------------- Fark sınamaları (tohumu değiştirir: en sonda)

  test("ücret farkı: kendi şubesindeki çalışanın ücreti, avansı, hatırlatıcısı ve kasadan ödemesi değişince yanıt bayt bayt aynı", async () => {
    const GENELDE = ["ay_ozeti", "odemeler", "kasadan_cikanlar", "kasa_raporlari"];
    const oncekiGenel: Record<string, string> = {};
    for (const [ad, girdi] of OKUMALAR) if (GENELDE.includes(ad)) oncekiGenel[ad] = (await cagir(null, ad, girdi())).metin;
    const once = await hepsi();
    await k.db.update(s.staff).set({ netSalary: 54_321 });
    await k.db.update(s.staffAdvances).set({ amount: 4_321 });
    for (const t of [s.cashOuts, s.expenseEntries, s.reminders] as const) await k.db.update(t).set({ amount: 26_003 }).where(eq(t.amount, 17_002));
    await k.db.update(s.invoices).set({ amount: 26_003, payable: 26_003 }).where(eq(s.invoices.payable, 17_002));
    await k.db.update(s.cashReports).set({ cashOut: 26_003, handedOver: 26_003 });
    for (const b of ["tuzla", "marina"]) await k.db.update(s.posDayReports).set({ z: sql`${s.posDayReports.z} || '{"cashOut": 26003, "handedOver": 26003}'::jsonb` }).where(eq(s.posDayReports.branchId, b));
    ayni(once, await hepsi(), "ücret");
    for (const [ad, girdi] of OKUMALAR) if (GENELDE.includes(ad)) assert.notEqual((await cagir(null, ad, girdi())).metin, oncekiGenel[ad], `${ad}: olumlu denetim, ücret bütün şubeleri görenin yanıtını değiştirir`);
  });

  /** `branch_id` taşıyan bütün tablolar (kişinin kapsamı dışında) */
  const tablolar = async () =>
    (await k.db.execute(sql`select c.table_name as ad from information_schema.columns c join information_schema.tables t on t.table_name = c.table_name and t.table_schema = c.table_schema where c.table_schema = 'public' and c.column_name = 'branch_id' and t.table_type = 'BASE TABLE' and c.table_name <> 'user_branch_scopes' order by 1`) as unknown as { ad: string }[]).map((r) => r.ad);

  /** Seçilen satırların bütün tutar ve yazı sütunlarını değiştirir (kısıtı izin vermeyen sütun atlanır); değişen sütun sayısı */
  const degistir = async (kosul: string) => {
    let n = 0;
    for (const t of await tablolar()) {
      const sutunlar = (await k.db.execute(sql`select column_name as ad, data_type as tip from information_schema.columns where table_schema = 'public' and table_name = ${t}`)) as unknown as { ad: string; tip: string }[];
      for (const c of sutunlar) {
        const deger = c.tip === "double precision" || c.tip === "numeric" ? `"${c.ad}" * 3 + 1234` : c.tip === "text" && /name|title|note|description|supplier|store|detail|body|reason|label/.test(c.ad) ? `"${c.ad}" || ' BASKA'` : null;
        if (!deger) continue;
        await k.db.transaction(async (tx) => {
          await tx.execute(sql.raw("set local session_replication_role = replica"));
          await tx.execute(sql.raw(`update "${t}" set "${c.ad}" = ${deger} where ${kosul}`));
        }).then(() => n++, () => {});
      }
    }
    return n;
  };
  const sil = async (kosul: string) => {
    for (const t of await tablolar())
      await k.db.transaction(async (tx) => {
        await tx.execute(sql.raw("set local session_replication_role = replica"));
        await tx.execute(sql.raw(`delete from "${t}" where ${kosul}`));
      });
  };

  test("fark: öbür şubelerin satırları değişince, adları değişince ve hepsi silinince yanıt bayt bayt aynı", async () => {
    const MAGAZALAR = `branch_id in ('nairobi', 'mombasa')`;
    const adDegis = (id: Sube) => k.db.update(s.branches).set({ name: `Yeni ${AD[id]}` }).where(eq(s.branches.id, id));
    const once = await hepsi();
    const genelOnce = (await cagir(null, "vardiya")).metin;
    assert.ok((await degistir(MAGAZALAR)) > 60);
    await adDegis("nairobi");
    await adDegis("mombasa");
    ayni(once, await hepsi(), "mağazalar değişti");
    assert.notEqual((await cagir(null, "vardiya")).metin, genelOnce, "olumlu denetim");
    // İşletme geneli kayıt: yalnız bütün Türk lirası şubeleri onun olan görür
    await k.db.update(s.reminders).set({ amount: 9_999, title: "Başka ödeme" }).where(sql`${s.reminders.branchId} is null`);
    await k.db.update(s.fixedExpenses).set({ amount: 9_999 }).where(sql`${s.fixedExpenses.branchId} is null`);
    await k.db.insert(s.expenseEntries).values({ date: k.dun, categoryId: (await k.db.select({ id: s.expenseCategories.id }).from(s.expenseCategories).limit(1))[0].id, description: "ortak", amount: 777, branchId: null, createdBy: "x" });
    ayni(await hepsi((x) => x !== BUTUN), once, "işletme geneli değişti");
    await degistir(`branch_id = 'marina'`);
    await k.db.update(s.posDayReports).set({ z: sql`${s.posDayReports.z} || '{"zTotal": 55555, "receiptCount": 9}'::jsonb` }).where(eq(s.posDayReports.branchId, "marina"));
    await adDegis("marina");
    ayni(await hepsi((x) => x === TEK), once, "öbür kafe değişti");
    await sil(MAGAZALAR);
    await sil(`branch_id = 'marina'`);
    ayni(await hepsi((x) => x === TEK), once, "öbür şubeler silindi");
    assert.equal((await k.db.select().from(s.cashOuts).where(and(inArray(s.cashOuts.branchId, ["marina", "nairobi", "mombasa"])))).length, 0);
  });
});
