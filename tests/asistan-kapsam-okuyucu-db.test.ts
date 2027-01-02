// Asistanın okuyucuları şubelerle sınırlı yöneticide (docs/ROLLER.md › Şubelerle sınırlı yönetici), gerçek Postgres'te. Uçtan
// gerçek oturumla koşan eşi tests/asistan-sinirli-uc-db.test.ts. Bu dosya kanalın kilidini atlayan bir düzenle kapının arkasını,
// kafesi olmayan kişi (kanalı kapalı) dahil sınar: istek bütün şubeleri gören bir oturumla açılır, tutucudaki kişi sınırlıdır (kilit
// oturuma bakar, kapı ve kıskaç tutucuya); oturumu kendisi okuyan üç okuyucu (Bugün, bekleyen işler, stok) sınırlı oturumla koşar.
// - fark: öbür şubelerin KENDİ satırları (şubesi yazılı her tablo, kasa durumu, satış listesinin kaydı, hesaplar) değişince ve
//   silinince yanıt BAYT BAYT aynı. Bütün işletmenin ortak kaydı bu sözün dışındadır, öbür şubeden gelen değişikliği de gösterir ve
//   aşağıda adıyla sınanır ("bilinen ortak kayıtlar"): uygulama siparişleri (site şubeyi göndermez), ürün bağlantısının çarpan onayı,
//   hammaddenin katalog fiyatı (yalnız ayın toplam mal maliyetinde), menünün Tükendi'si;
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
/** Yalnız vardiyaya elle yazılmış, Maaşlar'da satırı ve hesabı olmayan kişi */
const VARDIYADA: Record<Sube, string> = { tuzla: "Tolga Er", marina: "Pelin Ay", nairobi: "Achieng Odhiambo", mombasa: "Bakari Mwangi" };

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
      await k.db.update(s.shifts).set({ personRef: `n:${VARDIYADA[b].toLocaleLowerCase("tr")}`, personName: VARDIYADA[b] }).where(eq(s.shifts.branchId, b));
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
   * silmeyi ve okundu işaretini yutar ki okuma kilidi geçsin, kapı ve kıskaç sınırlı kişiyi görsün (kapı değişmiş oturum saymasın)
   */
  const sabit = (kisi: KapsamKisisi) => ({
    get kisi() {
      return kisi;
    },
    set kisi(_) {},
    get okundu() {
      return undefined;
    },
    set okundu(_) {},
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
      if (!gorur.includes(b)) assert.doesNotMatch(metin, new RegExp(`.{0,60}(?:iz-${b}|"${b}"|\\b${AD[b]}\\b|${CALISAN[b].split(" ")[0]}|${VARDIYADA[b].split(" ")[0]}).{0,40}`, "i"), ne);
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
    ["vardiya", () => ({}), /Tolga Er/],
    ["vardiya", () => ({ hafta: true }), /Tolga Er/],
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
    assert.match((await cagir(MAGAZA, "vardiya")).metin, /Achieng Odhiambo/);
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

  /** Tuzla'ya (ya da verilen şubeye) geçici ödeme hatırlatıcıları; dönüş: silen işlev */
  const hatirlat = async (...kalemler: [title: string, amount: number, branchId?: Sube][]) => {
    const vade = addDays(k.bugun, 3);
    const eklenen = await k.db
      .insert(s.reminders)
      .values(kalemler.map(([title, amount, branchId = "tuzla"]) => ({ title, kind: "diger" as const, amount, dueDate: vade, anchorDate: vade, repeat: "none" as const, branchId })))
      .returning({ id: s.reminders.id });
    return () => k.db.delete(s.reminders).where(inArray(s.reminders.id, eklenen.map((r) => r.id)));
  };
  const odemeler = async (kisi: KapsamKisisi | null, sube?: string) => {
    const v = JSON.parse((await cagir(kisi, "odemeler", sube ? { sube } : {})).metin) as { kalemler: { baslik: string }[]; ozet: Record<string, { toplam: number }> };
    return { adlar: v.kalemler.map((x) => x.baslik.replace(/ · .*$/, "")).sort(), toplam: v.ozet["45gun"].toplam };
  };

  test("adı hiçbir listede olmayana ödenecek para yazısından, yalnız vardiyada çalışan adından düşer: satırda, kategoride ve toplamda yok", async () => {
    const once = [await odemeler(TEK), await odemeler(IKI), (await cagir(TEK, "kasadan_cikanlar", { baslangic: k.dun })).metin];
    const sil = await hatirlat(["Berk'e ödenecek", 11_002], ["Fatma’ya verilecek", 11_002], ["Tolga 5000", 11_003], ["Tolga borcu", 11_003]);
    // Kategoriler bütün işletmenindir: adı öbür şubenin çalışanını anabilir
    const [kategori] = await k.db.insert(s.expenseCategories).values({ name: "Berk'e ödenecekler", section: "genel", sortOrder: 61 }).returning({ id: s.expenseCategories.id });
    const cikan = await k.db
      .insert(s.cashOuts)
      .values([
        { branchId: "tuzla", date: k.dun, kind: "harcama" as const, amount: 777, description: "kategorili borç", createdByName: "x" },
        { branchId: "tuzla", date: k.dun, kind: "harcama" as const, amount: 778, description: "Tolga yol", createdByName: "x" },
      ])
      .returning({ id: s.cashOuts.id });
    const [gider] = await k.db.insert(s.expenseEntries).values({ date: k.dun, categoryId: kategori.id, description: "kategorili borç", amount: 777, branchId: "tuzla", cashOutId: cikan[0].id, createdBy: "x" }).returning({ id: s.expenseEntries.id });
    try {
      assert.deepEqual([await odemeler(TEK), await odemeler(IKI), (await cagir(TEK, "kasadan_cikanlar", { baslangic: k.dun })).metin], once);
      assert.match((await cagir(null, "odemeler", { sube: "Tuzla" })).metin, /Berk'e ödenecek/, "olumlu denetim");
      assert.match((await cagir(null, "kasadan_cikanlar", { baslangic: k.dun, sube: "Tuzla" })).metin, /Berk'e ödenecekler/, "olumlu denetim");
    } finally {
      await sil();
      await k.db.delete(s.expenseEntries).where(eq(s.expenseEntries.id, gider.id));
      await k.db.delete(s.cashOuts).where(inArray(s.cashOuts.id, cikan.map((c) => c.id)));
      await k.db.delete(s.expenseCategories).where(eq(s.expenseCategories.id, kategori.id));
    }
  });

  test("şubenin adını taşıyan hesap ya da çalışan o şubenin ödemelerini düşürmez: Tümü ile tek tek şubeler aynı kalemleri verir", async () => {
    const sil = await hatirlat(["Tuzla kirası", 611], ["Zemin cilası", 612, "marina"]);
    const [hesap] = await k.db.insert(s.users).values({ name: "Tuzla şubesi", email: "tuzla-sube@ornek.com", role: "staff", branchId: "tuzla", passwordHash: "x" }).returning({ id: s.users.id });
    const [calisan] = await k.db.insert(s.staff).values({ name: "Marina Kaya", branchId: "marina", netSalary: 1, startMonth: k.ay }).returning({ id: s.staff.id });
    const [cikan] = await k.db.insert(s.cashOuts).values({ branchId: "tuzla", date: k.dun, kind: "harcama", amount: 613, description: "Tuzla için süt", createdByName: "x" }).returning({ id: s.cashOuts.id });
    try {
      const [tumu, tuzla, marina] = [await odemeler(IKI), await odemeler(IKI, "Tuzla"), await odemeler(IKI, "Marina")];
      assert.ok(tuzla.adlar.includes("Tuzla kirası") && tuzla.adlar.includes("IZ-tuzla ödeme"), tuzla.adlar.join(", "));
      assert.ok(marina.adlar.includes("Zemin cilası"), marina.adlar.join(", "));
      assert.deepEqual(tumu.adlar, [...tuzla.adlar, ...marina.adlar].sort());
      assert.equal(tumu.toplam, tuzla.toplam + marina.toplam);
      const cikanlar = JSON.parse((await cagir(IKI, "kasadan_cikanlar", { baslangic: k.dun })).metin) as { subeler: { sube: string; tutar: number }[] };
      assert.equal(cikanlar.subeler.find((x) => x.sube === "Tuzla")?.tutar, 5 + 211 + 613, JSON.stringify(cikanlar.subeler));
      // Çalışanın adı olarak "Marina" yine eler: ham başlıkta geçen ad
      assert.ok(!marina.adlar.includes("IZ-marina ödeme"));
    } finally {
      await sil();
      await k.db.delete(s.cashOuts).where(eq(s.cashOuts.id, cikan.id));
      await k.db.delete(s.staff).where(eq(s.staff.id, calisan.id));
      await k.db.delete(s.users).where(eq(s.users.id, hesap.id));
    }
  });

  test("vardiyaya elle yazılan iş sözü, şube adı ve sayı kişi sayılmaz: olağan kalemler toplamda kalır, yazılan kişinin kalemi düşer", async () => {
    const sil = await hatirlat(["Marina elektrik", 701], ["Temizlik malzemesi", 702], ["Yedek parça", 703], ["Yeni mağaza taksiti", 704], ["Su ödemesi", 705], ["Yazar kasa bakımı", 706], ["Makine 10. taksit", 707]);
    const silKisi = await hatirlat(["Ayşegül 5000", 11_004], ["Kerem 5000", 11_004]);
    const [cikan] = await k.db.insert(s.cashOuts).values({ branchId: "tuzla", date: k.dun, kind: "harcama", amount: 613, description: "Temizlik bezi", createdByName: "x" }).returning({ id: s.cashOuts.id });
    const oku = async () => [await odemeler(IKI), (await cagir(IKI, "kasadan_cikanlar", { baslangic: k.dun })).metin] as const;
    const once = await oku();
    const sozler = ["Ayşegül (Marina)", "Temizlik", "Yedek", "Yeni eleman", "Su", "Kasa", "Kerem 10"];
    await k.db.insert(s.shifts).values(sozler.map((personName, i) => ({ branchId: "marina", date: k.dun, personRef: `n:soz-${i}`, personName, kind: "work" as const, startMin: 600, endMin: 660, updatedByName: "x" })));
    try {
      const sonra = await oku();
      assert.deepEqual(sonra[0].adlar, once[0].adlar.filter((x) => x !== "Ayşegül 5000" && x !== "Kerem 5000"));
      assert.equal(sonra[0].toplam, once[0].toplam - 2 * 11_004);
      assert.equal(sonra[1], once[1], "kasadan çıkanlar");
      assert.match(sonra[1], /613|829/, "olumlu denetim");
    } finally {
      await k.db.delete(s.shifts).where(inArray(s.shifts.personName, sozler));
      await k.db.delete(s.cashOuts).where(eq(s.cashOuts.id, cikan.id));
      await silKisi();
      await sil();
    }
  });

  test("vardiyadaki hesabın adı sonradan değişse de düşer; rolü elle muhtasar seçilen beyanname düşer, kira stopajı, kira ve vergi adaşı kalır", async () => {
    const vade = addDays(k.bugun, 3);
    const [hesap] = await k.db.insert(s.users).values({ name: "Hatice Ak", email: "hatice@ornek.com", role: "staff", passwordHash: "x" }).returning({ id: s.users.id });
    await k.db.insert(s.shifts).values({ branchId: "tuzla", date: k.bugun, personRef: `u:${hesap.id}`, userId: hesap.id, personName: "Yeni eleman", kind: "work", startMin: 600, endMin: 900, updatedByName: "x" });
    const kalem = (title: string, kind: "diger" | "vergi" | "kira" | "fatura", amount: number, muhtasarRolu: "muhtasar" | "kira_stopaji" | null = null) => ({ title, kind, amount, muhtasarRolu, dueDate: vade, anchorDate: vade, repeat: "none" as const, branchId: "tuzla" });
    const eklenen = await k.db
      .insert(s.reminders)
      .values([
        ...[kalem("Hatice 5000", "diger", 16_001), kalem("Vergi dairesi beyannamesi", "vergi", 15_001, "muhtasar")],
        ...[kalem("Kira stopajı", "vergi", 801, "kira_stopaji"), kalem("Hatice KDV", "vergi", 802), kalem("Hatice Hanım kirası", "kira", 803), kalem("Muhasebe ücreti", "diger", 804)],
      ])
      .returning({ id: s.reminders.id });
    try {
      assert.match((await cagir(TEK, "vardiya")).metin, /Hatice Ak/, "vardiya güncel adı söyler");
      const { adlar } = await odemeler(TEK);
      const yeni = ["Hatice 5000", "Vergi dairesi beyannamesi", "Kira stopajı", "Hatice KDV", "Hatice Hanım kirası", "Muhasebe ücreti"];
      assert.deepEqual(yeni.filter((x) => adlar.includes(x)), yeni.slice(2));
    } finally {
      await k.db.delete(s.reminders).where(inArray(s.reminders.id, eklenen.map((r) => r.id)));
      await k.db.delete(s.shifts).where(eq(s.shifts.userId, hesap.id));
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
    // Ona kapalı ücret kartını kart açan yolun kendisi de geri çevirir: önizleme hiç okunmaz
    const ucret = ["personel_ucret_degistir", { kisi: "Nermin Kaya", netMaas: 18_000, kapsam: "bu_aydan_itibaren" }] as const;
    assert.match(JSON.stringify(await kart(null, ucret)), /17[.]?002/, "olumlu denetim");
    await assert.rejects(kart(TEK, ucret), (e: Error) => e.message === sinirMetin.tr.kapali);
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

  const durumYaz = (key: string, value: unknown) => k.db.insert(s.integrationState).values({ key, value }).onConflictDoUpdate({ target: s.integrationState.key, set: { value } });
  /** Bütün şubeleri görenin okuması: her olumlu denetim, kişinin yanıtını değiştirmeyen değişikliğin gerçekten bir şey değiştirdiğini gösterir */
  const genelOku = async (ad: string, girdi: Record<string, unknown>) => (await cagir(null, ad, girdi)).metin;
  /** İki fotoğraf arasında yanıtı değişen araçlar */
  const degisenler = (a: Map<string, string>, b: Map<string, string>) => [...new Set([...a].filter(([ad, metin]) => b.get(ad) !== metin).map(([ad]) => ad.split(" ")[1]))].sort();
  /** Kafenin ürünü reçeteli ve fiyatlı, son günde satılmış: mal maliyeti, tahmini stok ve çarpan onayı okunur */
  const hammadde = async () => (await k.db.select({ id: s.ingredients.id }).from(s.ingredients).where(eq(s.ingredients.name, "Deneme hammadde")))[0].id;
  let receteli = false;
  const receteKur = async () => {
    if (receteli) return;
    receteli = true;
    const id = await hammadde();
    await k.db.update(s.ingredients).set({ packagePrice: 40, packageSize: 1000 }).where(eq(s.ingredients.id, id));
    await k.db.insert(s.recipeItems).values({ productId: Number(k.kafeUrunu), ingredientId: id, qty: 200 } as never);
    for (const branchId of ["tuzla", "marina"]) {
      await k.db.insert(s.posDailySales).values({ date: k.dun, branchId, posName: "Deneme latte M", productId: Number(k.kafeUrunu), qty: 7, revenue: 636, gross: 700 } as never);
      await k.db.insert(s.wasteEntries).values({ date: k.dun, branchId, kind: "zayi", name: "Deneme hammadde", ingredientId: id, qty: 500, unit: "ml", createdByName: "x" });
    }
  };

  test("fark: öbür kafenin satış listesinin son günü, tek başına ortak kayıt ve öbür kasaların durumu yanıtı değiştirmez; hepsi bütün şubeleri görende bir şey değiştirir", async () => {
    const { ASILPOS_GROUP } = await import("../src/lib/branch-settings/groups");
    const { putBranchSetting } = await import("../src/server/branch-settings");
    const { forgetPosTills } = await import("../src/server/pos/tills");
    const { setCoverage, writeCoverage } = await import("../src/server/sales-coverage");
    const { stateKeysOf } = await import("../src/lib/asilpos/status");
    const gecis = async (b: Sube, switchDay: string) => {
      await k.kisiyle("genel", {}, () => k.db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, b, { switchDay }, "x")));
      forgetPosTills();
    };
    await receteKur();
    // İki kafe de geçen ayların birinin 10'unda AsilPOS'a geçmiş; o ayın eski kasa listesi ikisinde de yüklü
    const ay = addDays(k.bugun, -40).slice(0, 7);
    for (const b of ["tuzla", "marina"] as const) {
      await gecis(b, `${ay}-10`);
      // Tuzla'nın son günü kendi kaydında; Marina'nınki henüz yalnız ortak kayıtta (şube kaydından önce yüklenmiş liste)
      if (b === "tuzla") await writeCoverage(k.db as never, "tuzla", ay, `${ay}-09`);
      await k.db.insert(s.months).values({ month: ay, branchId: b }).onConflictDoNothing();
      await k.db.insert(s.salesLines).values({ month: ay, branchId: b, posName: "Deneme latte M", productId: Number(k.kafeUrunu), qty: 30, revenue: 3_000 } as never);
      for (const gun of ["13", "20"]) await k.db.insert(s.posDailySales).values({ date: `${ay}-${gun}`, branchId: b, posName: "Deneme latte M", productId: Number(k.kafeUrunu), qty: 11, revenue: 1_000, gross: 1_100 } as never);
    }
    const foto = async () => new Map([...(await hepsi((x) => x === TEK)), ["tuzla ay_ozeti geçiş ayı", (await cagir(TEK, "ay_ozeti", { ay })).metin], ...(await Promise.all(OKUMALAR.filter(([ad]) => !OTURUMLU.includes(ad) && !girdisiTuzla(ad)).map(async ([ad, girdi]) => [`nairobi ${ad} ${JSON.stringify(girdi())}`, (await cagir(MAGAZA, ad, girdi())).metin] as const)))]);
    const girdisiTuzla = (ad: string) => OKUMALAR.some(([x, girdi]) => x === ad && girdi().sube === "Tuzla");
    const once = await foto();
    const DURUMLAR: [ne: string, is: () => Promise<unknown>, olumlu: [string, Record<string, unknown>]][] = [
      ["ortak satış kaydı tek başına", () => setCoverage(k.db as never, ay, `${ay}-25`), ["ay_ozeti", { ay, sube: "Marina" }]],
      ["Marina'nın listesinin son günü (şubenin kaydı ve ortak kayıt)", () => writeCoverage(k.db as never, "marina", ay, `${ay}-15`), ["ay_ozeti", { ay, sube: "Marina" }]],
      [
        "Mombasa'nın kasasının stok özeti",
        async () => {
          const [u] = await k.db.select({ id: s.perakendeUrunler.id }).from(s.perakendeUrunler).where(eq(s.perakendeUrunler.branchId, "mombasa"));
          await k.db.update(s.perakendeUrunler).set({ azEsigi: 5 }).where(eq(s.perakendeUrunler.id, u.id));
          await k.db.insert(s.magazaStokOzetleri).values({ branchId: "mombasa", egitim: false, an: simdi, neden: "gun_sonu", gun: k.dun, bakiyeler: [[u.id, 2]], kasaKimligi: "KASA-ornek-0002", anahtar: "ozet-mombasa-1" });
        },
        ["stok_durumu", { sube: "Mombasa" }],
      ],
      [
        "Marina'nın kasasının reddedilen günü",
        async () => {
          const ret = { at: simdi.toISOString(), status: 409, error: "z_conflict", field: null, date: k.dun, zNo: 41, sentZNo: 42, clearedAt: null };
          await durumYaz(stateKeysOf("marina").write, { lastOk: null, lastError: ret, rejections: { [k.dun]: ret }, unverified: null });
        },
        ["asilpos_durumu", {}],
      ],
      [
        "Marina'nın kasasında bekleyen fiyat",
        async () => {
          await k.db.insert(s.productPrices).values({ productId: Number(k.kafeUrunu), price: 120, changedAt: simdi, onSite: false, source: "manual" } as never);
          await k.db.insert(s.posStale).values({ branchId: "marina", productId: Number(k.kafeUrunu), stalePrice: 90, staleSince: simdi });
        },
        ["menu_durumu", {}],
      ],
    ];
    for (const [ne, is, olumlu] of DURUMLAR) {
      const genel = await genelOku(...olumlu);
      await is();
      forgetPosTills();
      assert.notEqual(await genelOku(...olumlu), genel, `${ne}: olumlu denetim`);
      ayni(once, await foto(), ne);
    }
    // İmzası doğrulanamayan isteğin kasası bilinmez, sayaç bütün kartlarda aynıdır: sınırlı yöneticiye hiç gitmez
    const [satir] = await k.db.select().from(s.integrationState).where(eq(s.integrationState.key, stateKeysOf("marina").write));
    await durumYaz(stateKeysOf("marina").write, { ...(satir.value as object), unverified: { count: 9, lastAt: simdi.toISOString(), lastStatus: 401 } });
    assert.match(await genelOku("asilpos_durumu", {}), /en az 9 kez/, "olumlu denetim");
    ayni(once, await foto(), "imzasız istek");
    // Gün sonu, öbür şubelerin geçiş gününden söz etmez: hiçbir kasada gün yokken de
    for (const b of ["tuzla", "marina"] as const) await k.kisiyle("genel", {}, () => k.db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, b, { switchDay: null }, "x")));
    forgetPosTills();
    assert.match(await genelOku("gun_sonu", { baslangic: k.dun }), /bütün şubeler eski kasada/, "olumlu denetim");
    for (const kisi of [BUTUN, IKI, TEK, MAGAZA]) assert.doesNotMatch((await cagir(kisi, "gun_sonu", { baslangic: k.dun })).metin, /uyarilar|bütün şubeler/);
    for (const b of ["tuzla", "marina"] as const) await gecis(b, addDays(k.bugun, -40));
  });

  test("mağaza: kasadan gelen stok özetiyle dolu stok_durumu yalnız kendi mağazasının; kafenin markası hiçbir yanıtta yok", async () => {
    const urunler = await k.db.select({ id: s.perakendeUrunler.id, branchId: s.perakendeUrunler.branchId, ad: s.perakendeUrunler.ad }).from(s.perakendeUrunler);
    const [nairobi] = urunler.filter((u) => u.branchId === "nairobi");
    await k.db.update(s.perakendeUrunler).set({ azEsigi: 5 }).where(eq(s.perakendeUrunler.branchId, "nairobi"));
    await k.db.insert(s.magazaStokOzetleri).values({ branchId: "nairobi", egitim: false, an: simdi, neden: "gun_sonu", gun: k.dun, bakiyeler: [[nairobi.id, 3]], kasaKimligi: "KASA-ornek-0001", anahtar: "ozet-nairobi-1" });
    for (const girdi of [{ sube: "Nairobi" }, { sube: "Nairobi", hepsi: true }, { sube: "Nairobi", malzeme: "havlu" }]) {
      const r = await cagir(MAGAZA, "stok_durumu", girdi);
      assert.equal(r.hata, false, r.metin);
      const v = JSON.parse(r.metin) as { ozetAni: string; azKalanSayisi: number; azKalanlar: { urun: string; kalan: string; azKalanEsigi: number }[] };
      assert.deepEqual([v.azKalanSayisi, v.azKalanlar], [1, [{ urun: nairobi.ad, kalan: "3", azKalanEsigi: 5 }]]);
      assert.ok(v.ozetAni);
      izsiz(r.metin, ["nairobi"], "stok_durumu mağaza");
      assert.equal(r.metin, (await cagir(null, "stok_durumu", girdi)).metin, "daraltma mağazanın yanıtına dokunmaz");
    }
    assert.deepEqual(await cagir(TEK, "stok_durumu", { sube: "Nairobi" }), { hata: true, metin: KAPSAM_METINLERI.tr.SECIM });
    for (const [ad, girdi] of OKUMALAR) {
      const g = girdi();
      if (g.sube) g.sube = "Nairobi";
      assert.doesNotMatch((await cagir(MAGAZA, ad, g)).metin, /.{0,40}(?:laffogato|Yemeksepeti|Getir|Trendyol|Pavo).{0,40}/i, `${ad}: marka`);
    }
    assert.match(await genelOku("kasa_raporlari", { baslangic: k.dun, bitis: k.dun }), /laffogato\.net/, "olumlu denetim");
  });

  test("bilinen ortak kayıtlar: öbür şubeden gelen değişiklik yalnız adı yazılı aracın yanıtına iner, öbür şubenin adı ve tutarı görünmez", async (t) => {
    await receteKur();
    const id = await hammadde();
    const fatura = async (branchId: string, no: string, unitPrice: number) => {
      const [f] = await k.db.insert(s.invoices).values({ date: k.dun, supplier: `${CALISAN[branchId as Sube]} sütçü`, description: no, invoiceNo: no, category: "Hammadde & İçecek", amount: unitPrice * 10, payable: unitPrice * 10.1, unpaid: false, branchId, origin: "parasut", externalId: `ext-${no}` } as never).returning({ id: s.invoices.id });
      await k.db.insert(s.parasutProductLinks).values({ productKey: "pk-sut", productName: "Süt", ingredientId: id, factor: 1000, updatePrice: true } as never).onConflictDoNothing();
      await k.db.insert(s.parasutBillLines).values({ invoiceId: f.id, externalId: `l-${no}`, productKey: "pk-sut", productName: "Süt", quantity: 10, unit: "LT", unitPrice, vatRate: 1, netTotal: unitPrice * 10 } as never);
      return f.id;
    };
    await fatura("tuzla", "S-1", 41);
    const eski = { KARAOKE_SYNC_SECRET: process.env.KARAOKE_SYNC_SECRET, LAFFOGATO_URL: process.env.LAFFOGATO_URL };
    Object.assign(process.env, { KARAOKE_SYNC_SECRET: "ortak-kayit-testi-sahte-anahtar-0123456789", LAFFOGATO_URL: "http://127.0.0.1:9" });
    t.after(() => {
      for (const [ad, deger] of Object.entries(eski)) if (deger === undefined) delete process.env[ad];
      else process.env[ad] = deger;
    });
    await durumYaz("site_orders", { now: simdi.toISOString(), at: simdi.toISOString(), complete: true, skipped: 0, orders: [], calls: [] });
    await durumYaz("site_orders_sync", { lastOkAt: simdi.toISOString() });
    let once = await hepsi((x) => x === TEK);
    const ORTAKLAR: [ne: string, araclar: string[], is: () => Promise<unknown>][] = [
      ["uygulama siparişleri", ["bugun_ozeti"], () => durumYaz("site_orders", { now: simdi.toISOString(), at: simdi.toISOString(), complete: true, skipped: 0, calls: [], orders: [{ id: "o1", stage: "received" }, { id: "o2", stage: "ready" }] })],
      [
        "ürün bağlantısının çarpan onayı",
        ["stok_durumu", "stok_tahmini"],
        async () => {
          const invoiceId = await fatura("marina", "M-1", 190);
          await k.db.insert(s.ingredientPriceHolds).values({ ingredientId: id, invoiceId, productKey: "pk-sut", productName: "Süt", factor: 1000, quantity: 1, netTotal: 190, invoiceDate: k.dun, supplier: "Marina sütçüsü", packagePrice: 190, packageSize: 1000, prevPackagePrice: 40, prevPackageSize: 1000, status: "pending" } as never);
        },
      ],
      // Zayi ve eldeki stok malzeme maliyetini vermez (sinirli-cikti.ts): fiyatı söyleyen yalnız ayın toplamı
      ["hammaddenin katalog fiyatı", ["ay_ozeti"], () => k.db.update(s.ingredients).set({ packagePrice: 55 }).where(eq(s.ingredients.id, id))],
    ];
    for (const [ne, araclar, is] of ORTAKLAR) {
      await is();
      const sonra = await hepsi((x) => x === TEK);
      assert.deepEqual(degisenler(once, sonra), araclar, ne);
      for (const [ad, metin] of sonra) izsiz(metin, ["tuzla"], `${ne}: ${ad}`);
      once = sonra;
    }
    // Olumlu denetim: bütün şubeleri gören, iki araçta da malzeme maliyetini okur
    for (const [ad, girdi] of [["zayi_ikram", { ay: k.ay, sube: "Tuzla" }], ["stok_durumu", { sube: "Tuzla", hepsi: true }]] as const) {
      assert.match(await genelOku(ad, girdi), /malzemeMaliyeti|degerKdvHaric/, ad);
      assert.doesNotMatch((await cagir(TEK, ad, girdi)).metin, /maliyet|degerKdvHaric|FIFO/i, ad);
    }
  });

  test("menü durumu: başka şubenin personelinin Tükendi yaptığı ürün anıyla görünür (menü ortaktır), kim kapattığı görünmez", async () => {
    const eski = { KARAOKE_SYNC_SECRET: process.env.KARAOKE_SYNC_SECRET, LAFFOGATO_URL: process.env.LAFFOGATO_URL };
    Object.assign(process.env, { KARAOKE_SYNC_SECRET: "menu-durumu-testi-sahte-anahtar-0123456789", LAFFOGATO_URL: "http://127.0.0.1:9" });
    try {
      const { SOLD_OUT_KEY } = await import("../src/lib/site-menu/sold-out");
      await k.db.update(s.products).set({ siteMenuId: "deneme-latte", siteMenuSlot: "M" }).where(eq(s.products.id, Number(k.kafeUrunu)));
      const damga = simdi.toISOString();
      await durumYaz("menu_site_items", { now: damga, at: damga, items: [{ id: "deneme-latte", name: "Deneme latte", categoryKey: "kahve", categoryLabel: "Kahve", priceMinor: 10_000, priceMinorL: 0, isActive: false, sortOrder: 1, updatedAt: damga }] });
      await durumYaz(SOLD_OUT_KEY, { items: { "deneme-latte": { byId: null, by: CALISAN.marina, byRole: "staff", at: damga, siteUpdatedAt: damga } }, toggles: {} });
      const oku = async (kisi: KapsamKisisi | null) => JSON.parse((await cagir(kisi, "menu_durumu")).metin) as { tukendi: Record<string, unknown>[] };
      const [genel] = (await oku(null)).tukendi;
      assert.ok(typeof genel.ne_zaman === "string" && String(genel.kapatan).startsWith(CALISAN.marina), JSON.stringify(genel));
      const { kapatan: _k, ...kalan } = genel;
      void _k;
      for (const kisi of [BUTUN, IKI, TEK]) assert.deepEqual((await oku(kisi)).tukendi, [kalan]);
      assert.ok((await cagir(MAGAZA, "menu_durumu")).hata);
    } finally {
      for (const [ad, deger] of Object.entries(eski)) if (deger === undefined) delete process.env[ad];
      else process.env[ad] = deger;
      await k.db.delete(s.integrationState).where(inArray(s.integrationState.key, ["menu_site_items", "menu_sold_out"]));
      await k.db.update(s.products).set({ siteMenuId: null, siteMenuSlot: null }).where(eq(s.products.id, Number(k.kafeUrunu)));
    }
  });

  test("fark: kişinin şubelerine değmeyen hesap açılınca, adı değişince ve kapatılınca yanıt bayt bayt aynı; onun şubesine değen ve bütün şubeleri gören hesabın adı sayılır", async () => {
    const sil = await hatirlat(["Zeynep 5000", 5_151]);
    const once = await hepsi();
    const gorunur = async (kisi: KapsamKisisi) => (await odemeler(kisi)).adlar.includes("Zeynep 5000");
    const hesap = (x: Partial<typeof s.users.$inferInsert>) => k.db.insert(s.users).values({ name: "Zeynep Koç", email: "zeynep@ornek.com", role: "admin", passwordHash: "x", ...x }).returning({ id: s.users.id }).then((r) => r[0].id);
    const kapat = (id: number) => k.db.delete(s.users).where(eq(s.users.id, id));
    try {
      for (const kisi of [BUTUN, IKI, TEK]) assert.equal(await gorunur(kisi), true, "olumlu denetim");
      // Öbür şubenin sınırlı yöneticisi: şubesi users'ta boştur, kapsamı ayrı tabloda
      const obur = await hesap({ branchScoped: true });
      await k.db.insert(s.userBranchScopes).values({ userId: obur, branchId: "nairobi" });
      ayni(once, await hepsi(), "öbür şubenin sınırlı yöneticisi açıldı");
      await k.db.update(s.users).set({ name: "Selin Zeynep Tuzla" }).where(eq(s.users.id, obur));
      ayni(once, await hepsi(), "adı değişti");
      await k.db.update(s.users).set({ name: "Zeynep Koç", active: false }).where(eq(s.users.id, obur));
      ayni(once, await hepsi(), "kapatıldı");
      // Kapsamı kişinin şubesine de değince adı sayılır, kapatılmış olsa da
      await k.db.insert(s.userBranchScopes).values({ userId: obur, branchId: "tuzla" });
      for (const kisi of [BUTUN, IKI, TEK]) assert.equal(await gorunur(kisi), false, "ortak şube");
      await k.db.delete(s.userBranchScopes).where(eq(s.userBranchScopes.userId, obur));
      await kapat(obur);
      // Şubesiz personel: yalnız işletme geneli onun olan
      const subesiz = await hesap({ role: "staff" });
      ayni(await hepsi((x) => x !== BUTUN), once, "şubesiz personel açıldı");
      assert.equal(await gorunur(BUTUN), false, "işletme geneli onunsa sayılır");
      await k.db.update(s.users).set({ active: false }).where(eq(s.users.id, subesiz));
      ayni(await hepsi((x) => x !== BUTUN), once, "şubesiz personel kapatıldı");
      await kapat(subesiz);
      for (const branchId of ["marina", "nairobi"]) {
        const calisan = await hesap({ role: "staff", branchId });
        ayni(await hepsi((x) => x === TEK), once, `${branchId} personeli`);
        await kapat(calisan);
      }
      // Bütün şubeleri gören yönetici (sahip): adı bilerek sayılır
      const genel = await hesap({});
      for (const kisi of [BUTUN, IKI, TEK]) assert.equal(await gorunur(kisi), false, "bütün şubeleri gören");
      await kapat(genel);
      ayni(once, await hepsi(), "hepsi silindi");
    } finally {
      await sil();
    }
  });

  test("fark: öbür şubenin vardiyasına kalemin sözcüğünü taşıyan ad yazılınca yanıt bayt bayt aynı; kendi şubesininki ve bütün şubeleri görenin yanıtı değişir", async () => {
    const sil = await hatirlat(["Yazar kasa bakımı", 5_161], ["Parça siparişi", 5_162]);
    const once = await hepsi();
    const genel = await genelOku("odemeler", { sube: "Tuzla" });
    const vardiya = (branchId: Sube, personName: string) => k.db.insert(s.shifts).values({ branchId, date: k.dun, personRef: `n:${personName}`, personName, kind: "work", startMin: 600, endMin: 660, updatedByName: "x" });
    const eslesen = inArray(s.shifts.personName, ["Elektra Yazar", "Aslı Parça"]);
    try {
      for (const [branchId, ad] of [["marina", "Elektra Yazar"], ["nairobi", "Aslı Parça"]] as const) await vardiya(branchId, ad);
      // Vardiya kartı öbür şubenin kendi çalışanını onu görene gösterir: yalnız öbür şubeyi görmeyen kıyaslanır
      const sonra = await hepsi((x) => x === TEK);
      ayni(sonra, once, "öbür şubenin vardiyası");
      assert.notEqual(await genelOku("odemeler", { sube: "Tuzla" }), genel, "olumlu denetim: bütün şubeleri görende tutar gizlenir");
      await k.db.delete(s.shifts).where(eslesen);
      await vardiya("tuzla", "Elektra Yazar");
      const adlar = (await odemeler(TEK)).adlar;
      assert.deepEqual([adlar.includes("Yazar kasa bakımı"), adlar.includes("Parça siparişi")], [false, true], "kendi şubesinin vardiyası sayılır");
    } finally {
      await k.db.delete(s.shifts).where(eslesen);
      await sil();
    }
  });

  test("fark: öbür şubelerin kendi satırları ve adları değişince, hepsi silinince yanıt bayt bayt aynı", async () => {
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
