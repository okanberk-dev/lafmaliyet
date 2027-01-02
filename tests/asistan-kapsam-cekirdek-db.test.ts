// Asistanın şube kapsamı, çekirdek (docs/ROLLER.md › Şubelerle sınırlı yönetici), gerçek Postgres'te. Yazılı asistan sınırlı
// yöneticide yalnız kafesi olana açık; ses, sesle iş ve kalıcı izin herkesinde KAPALI:
// - çerezsiz istekte (Claude bağlantısı, ses) kapsam isteğin tutucusundaki kişiden okunur, "hepsi"ye düşmez;
// - kişinin "Tümü"sü (küme) araçlarda "Tümü"dür: rakam, bütün şubeleri gören yöneticininkiyle aynı (kümesi bütün Türk lirası
//   şubeleriyken) ya da şubelerinin toplamı; sessizce tek şubeye ya da boşa düşmez, küme belirteci kayda yazılmaz;
// - akan yanıtın gövdesinde (rota dönmüşken) tutucu yaşar;
// - uç, okuyucular ve kart düğmeleri kanalın anahtarına ve kişinin kafesine bakar; ses oturumu, sesle iş ve kalıcı izin ret verir.
// Çalıştırma: YONETICI_KAPSAMI_TEST_DATABASE_URL=… npx tsx --test tests/asistan-kapsam-cekirdek-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";

import { ALL_BRANCHES, BRANCH_COOKIE, KUME_ONEKI, kumeKapsami } from "../src/lib/branches";
import { sinirMetin } from "../src/lib/assistant/sinir-metin";
import { addDays, FIXED_REMINDER_NOTE } from "../src/lib/reminders";
import type { KapsamKisisi } from "../src/lib/yonetici-kapsami";
import { scriptedMessage, scriptedStream } from "../src/server/ai/assistant/scripted";
import * as s from "../src/server/db/schema";
import { AD, type Kisi, SUBELER, type Supurme, supurmeKur } from "./helpers/panel-supurmesi";

const SUNUCU = process.env.YONETICI_KAPSAMI_TEST_DATABASE_URL;

/** Bütün Türk lirası şubeleri (işletme geneli de onun) */
const BUTUN: KapsamKisisi = { role: "admin", subeKapsami: ["tuzla", "marina", "online"], anaIsletme: true };
/** İki kafe; işletme geneli onun değil */
const IKI: KapsamKisisi = { role: "admin", subeKapsami: ["tuzla", "marina"], anaIsletme: false };
const TEK: KapsamKisisi = { role: "admin", subeKapsami: ["tuzla"], anaIsletme: false };
const MAGAZA: KapsamKisisi = { role: "admin", subeKapsami: ["nairobi"], anaIsletme: false };

const ORTAK = "IZ-GENEL";

type Json = ReturnType<typeof JSON.parse>;

describe("asistanın şube kapsamı: çekirdek", { skip: !SUNUCU && "YONETICI_KAPSAMI_TEST_DATABASE_URL yok" }, () => {
  let k: Supurme;
  let kapsam: typeof import("../src/server/branch-scope");
  let araclar: typeof import("../src/server/mcp/tools");
  let ses: typeof import("../src/server/asistan-ses/ek-okuyucular");
  let simdi: Date;

  before(async () => {
    assert.ok(SUNUCU, "sunucu");
    k = await supurmeKur(SUNUCU, `lm_asistan_kapsam_${process.pid}`);
    const require = createRequire(import.meta.url);
    const p = require.resolve("next/server");
    require.cache[p] = { id: p, filename: p, loaded: true, exports: { ...require("next/server"), connection: async () => {}, after: () => {} } } as unknown as NodeJS.Module;
    kapsam = await import("../src/server/branch-scope");
    araclar = await import("../src/server/mcp/tools");
    ses = await import("../src/server/asistan-ses/ek-okuyucular");
    simdi = new Date();
    // Tedarikçinin adıyla eşleşen, hesabına işlenmeyi bekleyen kasa satırları: iki kafede ve bir mağazada
    for (const [branchId, amount] of [["tuzla", 480], ["marina", 90], ["nairobi", 70]] as const)
      await k.db.insert(s.cashOuts).values({ branchId, date: k.dun, kind: "teslim", amount, store: "Deneme tedarikçi", description: "ödeme", createdByName: "x" });
    // Yabancı para birimli şubeye fatura ve hatırlatıcı yazılamaz (P3): tohumun mağaza kayıtları "Tümü"nün kıyasını bozar
    await k.db.delete(s.invoices).where(inArray(s.invoices.branchId, ["nairobi", "mombasa"]));
    await k.db.delete(s.reminders).where(inArray(s.reminders.branchId, ["nairobi", "mombasa"]));
    // Tohumun personel ve hesap adları ("IZ-tuzla personel") bütün izli kayıtlarla söz paylaşır; asistan sınırlı yöneticide çalışanın
    // adını taşıyan ödemeyi eler (src/lib/assistant/kisisel-kalem.ts): burada gerçek kişi adı
    for (const [i, b] of SUBELER.entries()) {
      await k.db.update(s.staff).set({ name: `Nermin Kaya${i}` }).where(eq(s.staff.branchId, b));
      await k.db.update(s.users).set({ name: `Selin Korkmaz${i}` }).where(eq(s.users.branchId, b));
      await k.db.update(s.shifts).set({ personName: `Nermin Kaya${i}` }).where(eq(s.shifts.branchId, b));
    }
    await k.db.update(s.users).set({ name: "Ferhat Aksoy" }).where(isNull(s.users.branchId));
    // İşletme geneli kayıtlar: yalnız bütün Türk lirası şubeleri onun olan görür
    await k.db.insert(s.reminders).values({ title: `${ORTAK} ödeme`, amount: 70, dueDate: addDays(k.bugun, 1), anchorDate: addDays(k.bugun, 1), repeat: "monthly" });
    await k.db.insert(s.fixedExpenses).values({ name: `${ORTAK} sabit`, section: "genel", amount: 25, sortOrder: 90 });
    await k.db.insert(s.investments).values({ name: `${ORTAK} yatırım`, amount: 25 });
  });
  after(async () => k?.kapat());

  const arac = async (kisi: KapsamKisisi | null, ad: string, girdi: Record<string, unknown> = {}): Promise<Record<string, Json>> => {
    const t = araclar.TOOLS.find((x) => x.name === ad)!;
    return k.cerezsiz(kisi, async () => JSON.parse(JSON.stringify(await t.run(t.inputSchema.parse(girdi) as never, { base: "", now: simdi }))));
  };
  const okuyucu = <T>(kisi: KapsamKisisi | null, is: (o: ReturnType<typeof ses.ekOkuyucular>) => Promise<T>) =>
    k.cerezsiz(kisi, () => is(ses.ekOkuyucular({ id: k.ids.genel, name: "Deneme", role: "admin", active: true, sessionVersion: 1, branchId: null, branchActive: null, sinirli: false }, "yazili")));

  /** Metinde kişinin görmediği şube, işletme geneli kayıt ve küme belirteci yok */
  const izsiz = (v: unknown, gorur: readonly string[], ne: string) => {
    const metin = JSON.stringify(v);
    assert.doesNotMatch(metin, new RegExp(ORTAK, "i"), `${ne}: işletme geneli`);
    for (const b of SUBELER) if (!gorur.includes(b)) assert.doesNotMatch(metin, new RegExp(`iz-${b}|"${b}"|\\b${AD[b]}\\b`, "i"), ne);
    assert.ok(!metin.includes(KUME_ONEKI), `${ne}: küme belirteci`);
  };

  // ---------------------------------------------------------------- Çerezsiz istek

  test("çerezsiz istekte kapsam isteğin tutucusundaki kişiden: seçim yokken ve withBranchScope(\"hepsi\") içinde kümesi, öbür şube boş küme", async () => {
    const oku = (verilen: string | null) => (verilen === null ? kapsam.currentBranchScope() : kapsam.withBranchScope(verilen, () => kapsam.currentBranchScope()));
    for (const [kisi, kendi] of [[BUTUN, kumeKapsami(BUTUN.subeKapsami!, true)], [IKI, kumeKapsami(IKI.subeKapsami!, false)], [TEK, "tuzla"], [MAGAZA, "nairobi"]] as const) {
      const ne = kisi.subeKapsami!.join("+");
      await k.cerezsiz(kisi, async () => {
        assert.equal(await oku(null), kendi, ne);
        assert.equal(await oku(ALL_BRANCHES), kendi, `${ne}: hepsi`);
        assert.equal(await oku("mombasa"), KUME_ONEKI, `${ne}: öbür şube`);
        assert.equal(await kapsam.adresKapsami(null, []), kendi, `${ne}: adres`);
        const g = await kapsam.gorunurSubeler();
        assert.ok(g.kapsamli, ne);
        assert.deepEqual(g.subeler.map((b) => b.id).sort(), [...kisi.subeKapsami!].sort(), ne);
        assert.ok(g.gizli.includes("mombasa") && !g.gizli.includes(kisi.subeKapsami![0]!), ne);
        // Tek şubeli kapsam o şubeye kilitlidir (araçların `sube` girdisi de)
        assert.equal(await kapsam.staffBranchLock(), kisi.subeKapsami!.length === 1 ? kisi.subeKapsami![0] : null, ne);
        assert.ok(await kapsam.staffBranchRefusal({ role: "admin" }, "mombasa"), `${ne}: öbür şubenin kaydı`);
        assert.equal(await kapsam.staffBranchRefusal({ role: "admin" }, kisi.subeKapsami![0]), null, `${ne}: kendi kaydı`);
      });
    }
  });

  test("tutucusunda kişi olmayan çerezsiz istek bugünkü gibi (Claude bağlantısı bütün şubeleri gören yöneticinin); çerezli istekte de kişi aynı", async () => {
    await k.cerezsiz(null, async () => {
      assert.equal(await kapsam.kapsamliKisi(), null);
      assert.equal(await kapsam.currentBranchScope(), ALL_BRANCHES);
      assert.equal(await kapsam.withBranchScope("nairobi", () => kapsam.currentBranchScope()), "nairobi");
    });
    // Kapsamsız kişi tutucuda da kapsamsızdır
    await k.cerezsiz({ role: "admin", subeKapsami: null, anaIsletme: false }, async () => assert.equal(await kapsam.currentBranchScope(), ALL_BRANCHES));
    for (const [kisi, beklenen] of [["n", kumeKapsami(BUTUN.subeKapsami!, true)], ["t", "tuzla"], ["genel", ALL_BRANCHES], ["mudur", "tuzla"]] as const)
      await k.kisiyle(kisi, {}, async () => assert.equal(await kapsam.currentBranchScope(), beklenen, kisi));
  });

  test("ret metninin dili tutucudan da kişinin dilidir (oturum dilini tutucuya yazar)", async () => {
    await k.db.update(s.users).set({ locale: "en" }).where(eq(s.users.id, k.ids.n));
    try {
      const oturumdan = await k.kisiyle("n", {}, async () => ((await k.dal.getCurrentUser()), { kisi: k.tutucu.istekTutucusu()!.kisi!, ret: await kapsam.staffBranchRefusal({ role: "admin" }, "nairobi") }));
      assert.match(oturumdan.ret!, /your branches/);
      assert.equal(await k.cerezsiz(oturumdan.kisi, () => kapsam.staffBranchRefusal({ role: "admin" }, "nairobi")), oturumdan.ret);
    } finally {
      await k.db.update(s.users).set({ locale: null }).where(eq(s.users.id, k.ids.n));
    }
  });

  // ---------------------------------------------------------------- Claude bağlantısının araçları kümede

  /** Araç, girdi ve olumlu denetim: yanıtta Tuzla'nın verisi görünmeli (boş yanıt sınamayı geçirmesin) */
  const ARACLAR: [string, () => Record<string, unknown>, RegExp][] = [
    ["ay_ozeti", () => ({ ay: k.ay }), /"acikGun":20/],
    ["kasa_raporlari", () => ({ baslangic: k.dun, bitis: k.dun }), /"kasaFarki":-7|-7/],
    ["zayi_ikram", () => ({ gun: k.dun }), /iz-tuzla zayi/i],
    ["zayi_ikram", () => ({ ay: k.ay }), /iz-tuzla zayi/i],
    ["odemeler", () => ({}), /iz-tuzla/i],
    ["tedarikci_ozeti", () => ({ baslangic: `${k.ay}-01` }), /iz-tuzla/i],
  ];

  test("kümesi bütün Türk lirası şubeleri olan kişi, bütün şubeleri görenin \"Tümü\"süyle aynı rakamı alır (araç × seçim kipi)", async () => {
    for (const [ad, girdi, olumlu] of ARACLAR) {
      const genel = await arac(null, ad, girdi());
      const ne = `${ad} ${JSON.stringify(girdi())}`;
      assert.match(JSON.stringify(genel), olumlu, `${ne}: olumlu denetim`);
      assert.deepEqual(await arac(BUTUN, ad, girdi()), genel, ne);
      assert.deepEqual(await arac(BUTUN, ad, { ...girdi(), sube: "hepsi" }), genel, `${ne} hepsi`);
    }
  });

  test("iki kafesi olan: kasa raporları iki kasa ayrı, zayi iki kasanın; öbür şubenin izi yok; \"hepsi\" kendi şubeleri", async () => {
    const kasa = await arac(IKI, "kasa_raporlari", { baslangic: k.dun, bitis: k.dun });
    const genel = await arac(null, "kasa_raporlari", { baslangic: k.dun, bitis: k.dun });
    assert.deepEqual(kasa, genel);
    assert.equal(kasa.kapsam, "Tümü");
    for (const [ad, girdi, olumlu] of ARACLAR) {
      const kendi = await arac(IKI, ad, girdi());
      izsiz(kendi, ["tuzla", "marina"], ad);
      assert.match(JSON.stringify(kendi), olumlu, `${ad}: olumlu denetim`);
      assert.deepEqual(await arac(IKI, ad, { ...girdi(), sube: "Tümü" }), kendi, ad);
    }
    // "Tümü"de işletme geneli bloğu ayrı yazılmaz (yalnız tek şubede)
    assert.equal((await arac(IKI, "tedarikci_ozeti", {})).isletmeGeneli, undefined);
  });

  test("tek şubeli: \"hepsi\" ve seçimsiz soru kendi şubesi; öbür şube ile uydurma ad aynı metni alır, adı söylenmez", async () => {
    for (const [ad, girdi] of ARACLAR) {
      const kendi = await arac(TEK, ad, girdi());
      izsiz(kendi, ["tuzla"], ad);
      assert.deepEqual(await arac(TEK, ad, { ...girdi(), sube: "hepsi" }), kendi, ad);
      assert.deepEqual(await arac(TEK, ad, { ...girdi(), sube: "Tuzla" }), kendi, ad);
      const ret = async (kisi: KapsamKisisi, sube: string) => {
        const e = await arac(kisi, ad, { ...girdi(), sube }).then(() => assert.fail(`${ad} ${sube}: yanıt verdi`), (x: Error) => x);
        return e.message.replaceAll(sube, "…");
      };
      for (const kisi of [TEK, IKI]) {
        const uydurma = await ret(kisi, "Olmayan");
        for (const sube of ["Nairobi", "nairobi", "Mombasa"]) assert.equal(await ret(kisi, sube), uydurma, `${ad} ${sube}`);
        izsiz(uydurma, kisi.subeKapsami!, ad);
      }
      assert.equal(await ret(TEK, "Marina"), await ret(TEK, "Olmayan"), ad);
    }
  });

  // ---------------------------------------------------------------- Sesli asistanın okuyucuları kümede

  test("ses okuyucuları: kümede adıyla sorulan kendi şubesi açılır, \"hepsi\" kümesidir, öbür şube bulunamaz", async () => {
    const kume = kumeKapsami(IKI.subeKapsami!, false);
    await okuyucu(IKI, async (o) => {
      assert.equal(await o.kapsamla(undefined, () => kapsam.currentBranchScope()), kume);
      assert.equal(await o.kapsamla("Tuzla", () => kapsam.currentBranchScope()), "tuzla");
      assert.equal(await o.kapsamla("marina", () => kapsam.currentBranchScope()), "marina");
      assert.equal(await o.kapsamla("hepsi", () => kapsam.currentBranchScope()), kume);
      await assert.rejects(o.kapsamla("Nairobi", async () => 1), (e: Error) => /bulunamadı/.test(e.message) && !/Mombasa|kume:/.test(e.message));
      // Kapının daralttığı kapsam yine genişlemez
      await kapsam.withBranchScope("tuzla", () => assert.rejects(o.kapsamla("Marina", async () => 1), /yalnız Tuzla okunabilir/));
    });
    await okuyucu(TEK, async (o) => {
      assert.equal(await o.kapsamla("hepsi", () => kapsam.currentBranchScope()), "tuzla");
      assert.equal(await o.kapsamla("Tuzla", () => kapsam.currentBranchScope()), "tuzla");
    });
  });

  test("ses okuyucuları: eldeki stok kümenin bütün kasaları; hatırlatıcı, zayi, kasa günü ve onaylar yalnız kendi şubeleri", async () => {
    const genel = await okuyucu(null, (o) => o.eldekiStok(simdi));
    assert.deepEqual(genel.map((x) => x.sube), ["Tuzla", "Marina", "Nairobi", "Mombasa"]);
    assert.deepEqual(await okuyucu(IKI, (o) => o.eldekiStok(simdi)), genel.filter((x) => x.sube === "Tuzla" || x.sube === "Marina"));
    assert.deepEqual((await okuyucu(TEK, (o) => o.eldekiStok(simdi))).map((x) => x.sube), ["Tuzla"]);
    for (const [kisi, gorur] of [[IKI, ["tuzla", "marina"]], [TEK, ["tuzla"]]] as const) {
      const v = await okuyucu(kisi, async (o) => ({
        hatirlatici: await o.hatirlaticilar(simdi),
        zayi: await o.zayi(k.dun, k.dun),
        kasa: await o.kasaGunleri(k.dun, k.dun),
        ozel: await o.ozelGunler(simdi),
        fatura: await o.faturalar(k.dun, k.dun),
      }));
      izsiz(v, gorur, gorur.join("+"));
      assert.equal(v.zayi.length, gorur.length);
      assert.equal(v.kasa.length, gorur.length);
      assert.equal(v.fatura.length, gorur.length);
      assert.equal(v.hatirlatici.liste.length, gorur.length);
      const onay = await okuyucu(kisi, (o) => o.bekleyenOnaylar(simdi));
      assert.equal(onay.personel.reduce((a, x) => a + x.count, 0), gorur.length);
    }
  });

  test("ses fiyat önerisi: küme belirteci ne öneriye ne işlem geçmişine yazılır (işletme geneli onunsa \"hepsi\", değilse şube sorulur)", async () => {
    const yaz = (kisi: KapsamKisisi | null, oneri: number, sube?: string) =>
      okuyucu(kisi, (o) => o.kapsamla(sube, () => o.fiyatOnerisiYaz({ productId: Number(k.kafeUrunu), urun: "Deneme latte M", oneri, mevcutFiyat: 100, gerekce: "Deneme" }, simdi)));
    const son = async () => ({
      oneri: Object.fromEntries((await k.db.select({ kapsam: s.fiyatOnerileri.kapsam, oneri: s.fiyatOnerileri.oneri }).from(s.fiyatOnerileri).where(eq(s.fiyatOnerileri.productId, Number(k.kafeUrunu)))).map((r) => [r.kapsam, r.oneri])),
      gecmis: (await k.db.select({ branchId: s.activityLog.branchId, detail: s.activityLog.detail }).from(s.activityLog).where(eq(s.activityLog.action, "Asistan fiyat önerisi")).orderBy(desc(s.activityLog.id)).limit(1))[0],
    });
    const once = (await son()).oneri;
    assert.equal((await yaz(BUTUN, 111)).ok, true);
    const butun = await son();
    assert.deepEqual(butun.oneri, { ...once, [ALL_BRANCHES]: 111 });
    assert.equal(butun.gecmis?.branchId, null);
    assert.match(butun.gecmis!.detail!, /111/);
    const ret = await yaz(IKI, 112);
    assert.equal(ret.ok, false);
    assert.match((ret as { mesaj: string }).mesaj, /şube/);
    assert.deepEqual((await son()).oneri, butun.oneri, "yazılmadı");
    assert.equal((await yaz(IKI, 113, "Tuzla")).ok, true);
    const tek = await son();
    assert.deepEqual(tek.oneri, { ...butun.oneri, tuzla: 113 });
    assert.equal(tek.gecmis?.branchId, "tuzla");
    assert.equal((await k.db.select().from(s.fiyatOnerileri)).filter((r) => r.kapsam.startsWith(KUME_ONEKI)).length, 0);
  });

  // ---------------------------------------------------------------- Kart önizlemesi kümede

  /**
   * Kartın önizlemesi, kapı geçilmiş gibi: bu kartlar sınırlı yöneticiye kapalıdır ve planOp onları önizlemeden önce geri çevirir
   * (tests/asistan-kapsam-onay-db.test.ts). Burada ikinci kat sınanır: kapı bir gün açılsa da aday listesi kişinin şubeleriyle kalır
   */
  const onizle = async (ad: "kasa_satiri_ayri_tut" | "sabit_gider_bitir" | "yatirim_kaydi", girdi: Record<string, unknown>) => {
    const { PREVIEWS } = await import("../src/server/assistant-ops/preview");
    const { listBranches } = await import("../src/server/branches");
    const on = PREVIEWS[ad] as unknown as { preview(i: unknown, c: unknown): Promise<{ card: { lines: unknown } }> };
    return on.preview(girdi, { userId: k.ids.genel, scope: await kapsam.currentBranchScope(), branches: await listBranches(), now: simdi, role: "admin", dil: "tr" });
  };

  test("kasa satırı kartı: kümede kendi şubelerinin satırları aday olur, öbür şubeninki olmaz", async () => {
    const ac = (kisi: KapsamKisisi) =>
      k.cerezsiz(kisi, async () => onizle("kasa_satiri_ayri_tut", { gun: k.dun }).then(() => assert.fail("kart açıldı"), (e: Error) => e));
    for (const kisi of [BUTUN, IKI]) {
      const e = await ac(kisi);
      assert.match(e.message, /işlenmeyi bekleyen 2 kasa satırı var: [^;]*(?:480|90)[^;]*; [^;]*(?:480|90)/);
      assert.match(e.message, /Tuzla/);
      assert.match(e.message, /Marina/);
      izsiz(e.message, ["tuzla", "marina"], "aday");
    }
  });

  test("sabit gider ve yatırım kartı: aday listesi kişinin şubeleri; öbür şubenin ve (onun değilse) işletme genelinin kaydı bulunamaz", async () => {
    const ac = (kisi: KapsamKisisi | null, arac: "sabit_gider_bitir" | "yatirim_kaydi", girdi: Record<string, unknown>) =>
      k.cerezsiz(kisi, async () => onizle(arac, girdi).then((b) => ({ ok: true as const, metin: JSON.stringify(b.card.lines) }), (e: Error) => ({ ok: false as const, metin: e.message })));
    const gider = (kayit: string) => ["sabit_gider_bitir", { kayit, ay: k.bugun.slice(0, 7) }] as const;
    const yatirim = (kayit: string) => ["yatirim_kaydi", { kayit, tutar: 99 }] as const;
    for (const kart of [(b: string) => gider(`${b} sabit`), (b: string) => yatirim(`${b} yatırım`)]) {
      const [arac] = kart("x");
      for (const [kisi, acilir] of [[null, ["IZ-tuzla", "IZ-marina", ORTAK]], [BUTUN, ["IZ-tuzla", "IZ-marina", ORTAK]], [IKI, ["IZ-tuzla", "IZ-marina"]], [TEK, ["IZ-tuzla"]]] as const)
        for (const b of ["IZ-tuzla", "IZ-marina", "IZ-nairobi", "IZ-mombasa", ORTAK]) {
          const [ad, girdi] = kart(b);
          const r = await ac(kisi, ad, girdi);
          assert.equal(r.ok, (acilir as readonly string[]).includes(b), `${arac} ${kisi?.subeKapsami?.join("+") ?? "genel"} ${b}: ${r.metin.slice(0, 200)}`);
        }
    }
  });

  test("hatırlatıcının izlediği sabit gider: öbür şubenin aynı adlı kalemi hesaba girmez", async () => {
    const { planTahminEder, izlenenSabitGider } = await import("../src/server/assistant-ops/odemeler");
    const { listBranches } = await import("../src/server/branches");
    const oku = (kisi: KapsamKisisi | null, title: string) =>
      k.cerezsiz(kisi, async () => {
        const subeler = await listBranches();
        const gun = addDays(k.bugun, 1);
        // Veritabanında olmayan hatırlatıcı: kimliği 0
        const r = { id: 0, title, kind: "diger" as const, branchId: null, note: FIXED_REMINDER_NOTE, amount: 40, dueDate: gun, anchorDate: gun, repeat: "monthly" as const, createdAt: simdi, lastDoneAt: null };
        return { tahmin: await planTahminEder({ ...r, note: null } as never, k.ay, subeler), izlenen: (await izlenenSabitGider(0, r as never, subeler)) !== null };
      });
    assert.equal((await oku(null, "IZ-tuzla sabit")).tahmin, true, "olumlu denetim");
    assert.equal((await oku(IKI, "IZ-tuzla sabit")).tahmin, true);
    for (const ad of ["IZ-nairobi sabit", `${ORTAK} sabit`]) assert.deepEqual(await oku(IKI, ad), { tahmin: false, izlenen: false }, ad);
    assert.deepEqual(await oku(TEK, "IZ-marina sabit"), { tahmin: false, izlenen: false });
    assert.equal((await oku(BUTUN, `${ORTAK} sabit`)).tahmin, true);
  });

  // ---------------------------------------------------------------- Akan yanıtın gövdesi

  test("akış gövdesi: rota dönmüşken de tutucu yaşar; araç kişinin kümesiyle okur, öbür şubeyi göremez", async () => {
    const { handleAssistantPost } = await import("../src/server/ai/assistant/handler");
    const { liveAssistantDeps } = await import("../src/server/ai/assistant/service");
    const { kapsamliRota, istekTutucusu } = k.tutucu;
    const { listBranches } = await import("../src/server/branches");
    let rotaDondu = false;
    const gorulen: Record<string, unknown>[] = [];
    // Asistan sınırlı yöneticiye açılmış olsaydı: gerçek uç ve gerçek kapsam, yalnız kişi denetimi ve model sahte
    const okuyanArac = {
      // Kapının tablosunda kararı olan bir ad: çıktısı aynen geçer (src/lib/assistant/sinirli-cikti.ts)
      name: "zayi_ikram",
      label: "Kapsam",
      kapsam: "sube" as const,
      description: "x",
      inputSchema: z.object({}).strict(),
      run: async () => {
        await new Promise((r) => setTimeout(r, 5));
        const g = { rotaDondu, kisi: istekTutucusu()?.kisi?.subeKapsami, scope: await kapsam.currentBranchScope(), subeler: (await listBranches()).map((b) => b.id).sort(), obur: await kapsam.withBranchScope("nairobi", () => kapsam.currentBranchScope()) };
        gorulen.push(g);
        return g;
      },
    };
    let tur = 0;
    const POST = kapsamliRota((request: Request) =>
      handleAssistantPost(request, {
        ...liveAssistantDeps,
        enabled: () => true,
        user: async () => ({ id: (await k.dal.getCurrentUser())!.id, role: "admin" }),
        status: async () => ({ state: "on", usedToday: 0, cap: 10 }),
        start: async () => 1,
        finish: async () => {},
        setup: async (page, me) => ({
          ...(await liveAssistantDeps.setup(page, me)),
          tools: [okuyanArac as never],
          client: { beta: { messages: { stream: () => scriptedStream(tur++ === 0 ? scriptedMessage({ content: [{ type: "tool_use", id: "t1", name: "zayi_ikram", input: {} }] as never, stop_reason: "tool_use" }) : scriptedMessage({ content: [{ type: "text", text: "Tamam", citations: null }], stop_reason: "end_turn" })) } } } as never,
        }),
      }),
    );
    const eskiAnahtar = process.env.ANTHROPIC_API_KEY;
    process.env.ANTHROPIC_API_KEY = "sahte-anahtar-istek-gitmez";
    try {
      const istek = () => new Request("https://panel.ornek.com/api/asistan", { method: "POST", headers: { origin: "https://panel.ornek.com", host: "panel.ornek.com", "content-type": "application/json" }, body: JSON.stringify({ message: "Dün ne sattık?", history: [], page: { path: "/panel", branch: "nairobi" } }) });
      let res!: Response;
      await k.kisiyle("n", { cerez: "nairobi" }, async () => void (res = await POST(istek())));
      assert.equal(res.status, 200, res.status === 200 ? "" : await res.clone().text());
      rotaDondu = true;
      // Gövde tutucunun dışında, rota döndükten sonra okunur
      assert.equal(k.tutucu.kisiDeposu.getStore(), undefined);
      const metin = await res.text();
      assert.match(metin, /Tamam/);
    } finally {
      if (eskiAnahtar === undefined) delete process.env.ANTHROPIC_API_KEY;
      else process.env.ANTHROPIC_API_KEY = eskiAnahtar;
    }
    const kume = kumeKapsami(BUTUN.subeKapsami!, true);
    assert.deepEqual(gorulen, [{ rotaDondu: true, kisi: BUTUN.subeKapsami, scope: kume, subeler: ["marina", "online", "tuzla"], obur: KUME_ONEKI }]);
  });

  // ---------------------------------------------------------------- Kanalın anahtarı

  const SINIRLI: Kisi[] = ["n", "t", "l", "ikiMagaza", "kanal"];
  /** Açık, Türk lirasıyla çalışan kafesi olanlar: yazılı asistan yalnız onlara açık */
  const KAFELI: Kisi[] = ["n", "t"];
  /** Yazılı kanalın anahtarı kapalıyken */
  const anahtarKapali = async <T>(is: () => Promise<T>): Promise<T> => {
    const { SINIRLI_KANALLAR } = await import("../src/lib/assistant/arac-kapsami");
    const kanallar = SINIRLI_KANALLAR as Record<string, boolean>;
    assert.equal(kanallar.yazili, true);
    kanallar.yazili = false;
    try {
      return await is();
    } finally {
      kanallar.yazili = true;
    }
  };
  const yonlenir = (e: Error & { to?: string }) => e.message === "NEXT_REDIRECT" && /^\/panel/.test(e.to ?? "");

  test("yazılı uç: kafesi olmayan sınırlı yöneticiye ve anahtar kapalıyken hepsine GET ve POST 401, soru satırı açılmaz; kafesi olana, bütün şubeleri görene ve müdüre açık", async () => {
    const uc = (await import("../src/app/api/asistan/route")) as { GET: (r: Request) => Promise<Response>; POST: (r: Request) => Promise<Response> };
    const adres = "https://panel.ornek.com/api/asistan";
    const post = () => uc.POST(new Request(adres, { method: "POST", headers: { origin: "https://panel.ornek.com", host: "panel.ornek.com", "content-type": "application/json" }, body: JSON.stringify({ message: "Dün ne sattık?", history: [] }) }));
    const kapali = async (kisi: Kisi) =>
      k.kisiyle(kisi, { cerez: "tuzla" }, async () => {
        for (const res of [await uc.GET(new Request(adres)), await post()]) {
          assert.equal(res.status, 401, kisi);
          assert.deepEqual(Object.keys((await res.json()) as object), ["error"], kisi);
        }
      });
    for (const kisi of SINIRLI.filter((x) => !KAFELI.includes(x))) await kapali(kisi);
    await anahtarKapali(async () => {
      for (const kisi of SINIRLI) await kapali(kisi);
    });
    assert.equal((await k.db.select().from(s.aiCalls)).length, 0);
    for (const kisi of ["genel", "mudur", ...KAFELI] as const) await k.kisiyle(kisi, {}, async () => assert.equal((await uc.GET(new Request(adres))).status, 200, kisi));
    // Tutucusu kurulmamış istekte de (rota kendi tutucusunu kurar) hata değil, aynı yanıt
    for (const [kisi, durum] of [["n", 200], ["l", 401]] as const) await k.kisiyle(kisi, {}, async () => k.tutucu.kisiDeposu.exit(async () => assert.equal((await uc.GET(new Request(adres))).status, durum, kisi)));
  });

  test("okuyucular: kafesi olan sınırlı yönetici kendi oturumuyla okur, komisyon ve içgörü ona da kapalı; kafesi olmayan, anahtarı kapalı ve yalnız tutucudaki kişi okuyamaz", async () => {
    const { assistantReads: r } = await import("../src/server/assistant-reads");
    const okumalar: Record<string, () => Promise<unknown>> = {
      today: () => r.today(),
      pending: () => r.pending(),
      stockAccess: () => r.stockAccess(),
      cashOuts: () => r.cashOuts(k.dun, k.dun, null),
      cashOutInvoices: () => r.cashOutInvoices(null),
      commission: () => r.commission(null),
      dailyRevenue: () => r.dailyRevenue(null),
      monthRevenue: () => r.monthRevenue(null, [k.ay]),
      comparison: () => r.comparison(null, simdi),
      insights: () => r.insights(null, simdi),
    };
    const RET = /yalnız yöneticiye|oturum ister/;
    const ISLETME = ["commission", "insights"];
    for (const [ad, oku] of Object.entries(okumalar)) {
      for (const kisi of KAFELI)
        await k.kisiyle(kisi, {}, async () => {
          if (ISLETME.includes(ad)) return assert.rejects(oku(), RET, `${ad} ${kisi}`);
          await oku();
        });
      for (const kisi of SINIRLI.filter((x) => !KAFELI.includes(x))) await k.kisiyle(kisi, {}, () => assert.rejects(oku(), RET, `${ad} ${kisi}`));
      for (const kisi of KAFELI) await anahtarKapali(() => k.kisiyle(kisi, {}, () => assert.rejects(oku(), RET, `${ad} ${kisi} anahtar`)));
      for (const kisi of [BUTUN, TEK]) await k.cerezsiz(kisi, () => assert.rejects(oku(), RET, `${ad} çerezsiz`));
    }
  });

  test("ses oturumu hiçbirine açılmaz; kart düğmeleri kafesi olmayana ve anahtar kapalıyken hepsine ret verir, plan satırı değişmez", async () => {
    const { sesOturumDeps } = await import("../src/server/asistan-ses/varsayilan");
    const { belgeDeps } = await import("../src/server/asistan-ses/belge-varsayilan");
    const kart = await import("../src/server/actions/assistant-ops");
    const [plan] = await k.db.insert(s.assistantOps).values({ userId: k.ids.n, tool: "kasadan_cikan_kaydet", input: {}, preview: {}, branch: "tuzla", expiresAt: new Date(Date.now() + 600_000) }).returning();
    for (const kisi of SINIRLI)
      await k.kisiyle(kisi, {}, async () => {
        assert.equal(await sesOturumDeps.oturum(), null, kisi);
        assert.equal(await belgeDeps.oturum(), null, kisi);
      });
    const dugmeler = [() => kart.confirmAssistantOp(plan.id), () => kart.cancelAssistantOp(plan.id), () => kart.readAssistantOp(plan.id), () => kart.undoAssistantOp(plan.id, true)];
    const kapali = async (kisi: Kisi) =>
      k.kisiyle(kisi, {}, async () => {
        for (const is of dugmeler) assert.deepEqual(await is(), { status: "refused", message: sinirMetin("tr").kapali, undoUntil: null }, kisi);
      });
    for (const kisi of SINIRLI.filter((x) => !KAFELI.includes(x))) await kapali(kisi);
    await anahtarKapali(async () => {
      for (const kisi of SINIRLI) await kapali(kisi);
    });
    assert.deepEqual((await k.db.select().from(s.assistantOps).where(eq(s.assistantOps.id, plan.id)))[0], plan);
  });

  test("sesle iş ucu ve köprü: sınırlı yöneticiye kapalı; görüşme açıldıktan sonra sınırlanan hesap da işi yaptıramaz", async () => {
    const { islemDeps } = await import("../src/server/asistan-ses/islem-varsayilan");
    const { islemIstegi, kopruIzni } = await import("../src/server/asistan-ses/islem");
    const { VARSAYILAN_ASISTAN_SES_AYARI } = await import("../src/server/asistan-ses/bayrak");
    const OTURUM = "oturum-kimligi-aaaaaaaa";
    const env = { AGENT_TOOL_SECRET: "arac-gizli-degeri-en-az-otuz-iki-karakter-uzun-1", AGENT_SESSION_SECRET: "oturum-imza-anahtari-en-az-otuz-iki-karakter-uzun-2", ELEVENLABS_API_KEY: "sk_sahte", ELEVENLABS_PANEL_AGENT_ID: "agent_ornek_0001" };
    const planlanan: unknown[] = [];
    // Gerçek kişi, oturum, şube ve ekran okuması; yalnız ayar, görüşme ve kartı açan işlev sahte
    const depsOf = (id: number, over: Partial<typeof islemDeps> = {}): typeof islemDeps => ({
      ...islemDeps,
      env,
      ayar: async () => ({ ...VARSAYILAN_ASISTAN_SES_AYARI, enabled: true, deneme: false, roller: ["admin", "manager"], mikrofon: true }),
      sameOrigin: () => true,
      gorusme: async () => ({ id: 1, userId: id, sube: "tuzla", createdAt: new Date() }),
      planla: async (...a) => {
        planlanan.push(a);
        return { id: "k1" } as never;
      },
      ...over,
    });
    const kart = (d: typeof islemDeps) => islemIstegi(new Request("http://panel.test/api/asistan-ses/islem", { method: "POST", body: JSON.stringify({ is: "kart", oturum: OTURUM, arac: "zayi_ikram_ekle", girdi: { sube: "tuzla", urun: "Latte", miktar: 1, tur: "zayi" }, soz: "latte döküldü", temiz: true, sube: "tuzla" }) }), d);
    const kopru = (id: number) => kopruIzni(id, OTURUM, "tuzla", { ...depsOf(id), tavanDolduMu: async () => false });
    for (const kisi of SINIRLI)
      await k.kisiyle(kisi, { cerez: "tuzla" }, async () => {
        const id = k.ids[kisi];
        assert.equal((await kart(depsOf(id))).status, 401, kisi);
        // Oturum sınırlanmadan önce okunmuş olsa da hesap veritabanından yeniden sorulur
        const res = await kart(depsOf(id, { oturum: async () => ({ id }) }));
        assert.equal(res.status, 403, kisi);
        assert.doesNotMatch(JSON.stringify(await res.json()), /tuzla|marina|nairobi|mombasa/i, kisi);
        const izin = await kopru(id);
        assert.equal(izin.ok ? 200 : izin.status, 403, kisi);
      });
    assert.deepEqual(planlanan, []);
    // Olumlu denetim: bütün şubeleri gören yöneticide aynı istek kartı açar, köprü geçer
    await k.kisiyle("genel", { cerez: "tuzla" }, async () => {
      const res = await kart(depsOf(k.ids.genel));
      assert.equal(res.status, 200, await res.clone().text());
      assert.deepEqual(await kopru(k.ids.genel), { ok: true });
    });
    assert.equal(planlanan.length, 1);
  });

  test("kalıcı izin: sınırlı yönetici veremez, kapatamaz, kartını açamaz; asılken verdiği izin sınırlanınca kapanır, hiçbir şey yazılmaz, zilinde satırı yok", async () => {
    const eylem = await import("../src/server/actions/asistan-izinleri");
    const { kaliciIzinAdina } = await import("../src/server/kalici-izin-baglami");
    const { runStandingPermissions } = await import("../src/server/kalici-izin");
    const { loadPanelNotifications } = await import("../src/server/actions/notifications");
    const satir = (userId: number) => ({ userId, sessionVersion: 1, tool: "vardiya_hafta_kopyala", template: { hedef: "gelecek_hafta" }, branch: "tuzla", weekdays: [1, 2, 3, 4, 5, 6, 7], maxRecords: 5, maxMoney: 0, expiresAt: new Date(Date.now() + 86_400_000) });
    const okuIzin = async (id: number) => (await k.db.select().from(s.assistantStanding).where(eq(s.assistantStanding.id, id)))[0];
    try {
      // Ayar açık ve deneme kapalı: koşucu izinlere gerçekten bakar
      await k.db.insert(s.integrationState).values({ key: "asistan.settings", value: { enabled: true, deneme: false } });
      for (const kisi of SINIRLI) {
        const [izin] = await k.db.insert(s.assistantStanding).values(satir(k.ids[kisi])).returning();
        await k.kisiyle(kisi, {}, async () => {
          const taslak = { tool: "vardiya_hafta_kopyala", template: { hedef: "gelecek_hafta" }, branch: "tuzla", weekdays: [1], maxRecords: 5, maxMoney: 0, days: 7 } as never;
          for (const is of [() => eylem.kaliciIzinVer(taslak), () => eylem.kaliciIzniKapat(izin.id), () => eylem.kaliciIzinKartiniAc(izin.id)]) await assert.rejects(is, yonlenir, kisi);
        });
        assert.deepEqual(await okuIzin(izin.id), izin, `${kisi}: satır değişmedi`);
        // Koşucunun bağlamında oturum: yalnız asıl yönetici
        await k.cerezsiz(null, async () => assert.equal(await kaliciIzinAdina({ userId: k.ids[kisi], standingId: izin.id, sessionVersion: 1 }, () => k.dal.getCurrentUser()), null, kisi));
      }
      const once = await k.db.select().from(s.shifts);
      const ozet = await k.cerezsiz(null, () => runStandingPermissions(new Date()));
      assert.deepEqual(ozet, { ran: 0, applied: 0, cards: 0, idle: 0, failed: 0, closed: SINIRLI.length, skipped: 0, errors: 0 });
      assert.deepEqual(await k.db.select().from(s.shifts), once);
      assert.deepEqual([...new Set((await k.db.select().from(s.assistantStanding)).map((r) => `${r.active} ${r.closeReason}`))], ["false asil"]);
      for (const kisi of SINIRLI) await k.kisiyle(kisi, {}, async () => assert.deepEqual((await loadPanelNotifications()).filter((n) => n.id.startsWith("asistan-izni")), [], kisi));
      // Olumlu denetim: aynı hesap asıl yönetici olsaydı satırı görürdü
      await k.kisiyle("t", { asil: true }, async () => assert.equal((await loadPanelNotifications()).filter((n) => n.id.startsWith("asistan-izni")).length, 1));
    } finally {
      await k.db.delete(s.assistantStanding);
      await k.db.delete(s.integrationState).where(eq(s.integrationState.key, "asistan.settings"));
    }
  });

  test("şube çerezi kümenin dışını açmaz: kapsam sunucudaki kişiden", async () => {
    await k.kisiyle("n", { cerez: "nairobi" }, async () => {
      assert.equal(await kapsam.currentBranchScope(), kumeKapsami(BUTUN.subeKapsami!, true));
    });
    assert.equal(BRANCH_COOKIE, "laf_sube");
  });
});
