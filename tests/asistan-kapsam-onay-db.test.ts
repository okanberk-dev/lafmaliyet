// Onay kartının kapsam kapısı, gerçek Postgres'te (T37; docs/ROLLER.md › Şubelerle sınırlı yönetici): kart açıldıktan sonra sınırlanan ya da
// şubesi alınan yönetici o kartı onaylayamaz, geri alamaz, okuyamaz. Kapı bayatlık denetiminden (iletisi güncel değeri taşır) ve planın
// tüketilmesinden ÖNCE: kart beklemede, Geri al hakkı yerinde kalır. Kartı açan iki yol da (tek kart, çok adımlı plan) aynı kapıyı sorar.
// Düğmelerin eylemi sınırlı yöneticiye bugün kapalı: burada onun arkasındaki çekirdek çağrılır. Koşum:
//   TEST_DATABASE_URL=postgres://localhost/deneme npm run test:db -- tests/asistan-kapsam-onay-db.test.ts
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { desc, eq } from "drizzle-orm";

import type { OpCard, OpOutcome } from "../src/lib/assistant/ops";
import { isOpName } from "../src/lib/assistant/op-specs";
import { SINIRLI_ARACLAR } from "../src/lib/assistant/arac-kapsami";
import { sinirMetin } from "../src/lib/assistant/sinir-metin";
import { sonucMetin } from "../src/lib/assistant/sonuc-metin";
import { addDays } from "../src/lib/reminders";
import { KAPSAM_METINLERI } from "../src/lib/yonetici-kapsami";
import * as s from "../src/server/db/schema";
import { type Supurme, supurmeKur } from "./helpers/panel-supurmesi";

const SUNUCU = process.env.YONETICI_KAPSAMI_TEST_DATABASE_URL;
const YOK = sonucMetin("tr").onay.bulunamadi;
const KAYIT = KAPSAM_METINLERI.tr.KAYIT;
const { kapali: KAPALI, isletme: ISLETME } = sinirMetin("tr");

describe("onay kartının kapsam kapısı", { skip: !SUNUCU && "YONETICI_KAPSAMI_TEST_DATABASE_URL yok" }, () => {
  let k: Supurme;
  let plan: typeof import("../src/server/assistant-ops/plan");
  let onay: typeof import("../src/server/assistant-ops/confirm");

  before(async () => {
    assert.ok(SUNUCU, "sunucu");
    k = await supurmeKur(SUNUCU, `lm_kapsam_onay_${process.pid}`);
    const require = createRequire(import.meta.url);
    const p = require.resolve("next/server");
    require.cache[p] = { id: p, filename: p, loaded: true, exports: { ...require("next/server"), connection: async () => {}, after: () => {} } } as unknown as NodeJS.Module;
    plan = await import("../src/server/assistant-ops/plan");
    onay = await import("../src/server/assistant-ops/confirm");
    // Vardiya kartları hesabı olan çalışanla
    for (const [ad, sube] of [["Ayşe Marinalı", "marina"], ["Mehmet Tuzlalı", "tuzla"]] as const) {
      const [u] = await k.db.insert(s.users).values({ name: ad, email: `${sube}-vardiya@ornek.com`, role: "staff", branchId: sube, passwordHash: "x" }).returning({ id: s.users.id });
      await k.db.insert(s.shifts).values({ date: k.bugun, branchId: sube, personRef: `u:${u.id}`, personName: ad, kind: "work", startMin: 600, endMin: 900 });
    }
  });
  after(async () => k?.kapat());

  const me = () => ({ id: k.ids.n, name: "n", role: "admin" as const });
  /** Aynı hesabın kapsamı: null sınırsız */
  const kapsam = async (subeler: readonly string[] | null) => {
    await k.db.update(s.users).set({ branchScoped: subeler !== null }).where(eq(s.users.id, k.ids.n));
    await k.db.delete(s.userBranchScopes).where(eq(s.userBranchScopes.userId, k.ids.n));
    if (subeler) await k.db.insert(s.userBranchScopes).values(subeler.map((branchId) => ({ userId: k.ids.n, branchId })));
  };
  const istek = <T>(is: () => Promise<T>) => k.kisiyle("n", {}, async () => (await k.dal.getCurrentUser(), is()));
  const ac = (ad: string, girdi: unknown) => istek(() => plan.planOp(me(), ad as never, girdi, { scope: "hepsi" }));
  const hata = (is: Promise<unknown>) => is.then(() => assert.fail("reddedilmedi"), (e: Error) => e);
  const onayla = (id: string): Promise<OpOutcome> =>
    istek(async () => {
      const a = await onay.confirmOp(me(), id, new Date());
      return a.ikinci ? onay.confirmOp(me(), id, new Date(Date.now() + 8000), [], "tr", { anahtar: a.ikinci.anahtar }) : a;
    });
  const geriAl = (id: string) => istek(() => onay.undoOp(me(), id, new Date()));
  const oku = (id: string) => istek(() => onay.readOp(me(), id, new Date()));
  const vazgec = (id: string) => istek(() => onay.cancelOp(me(), id, new Date()));
  const satir = async (id: string) => (await k.db.select().from(s.assistantOps).where(eq(s.assistantOps.id, id)))[0];
  const yazilan = async () => JSON.stringify(await Promise.all([s.wasteEntries, s.cashOuts, s.expenseEntries, s.stockEntries, s.shifts, s.stockCounts].map((t) => k.db.select().from(t as typeof s.wasteEntries))));
  const planSayisi = async () => (await k.db.select({ id: s.assistantOps.id }).from(s.assistantOps)).length;

  /** Sınırlı yöneticiye açık dokuz kartın girdisi */
  const KARTLAR = (sube: string, kisi: string): [string, unknown][] => [
    ["sayim_miktari", { sube, hammadde: "Deneme hammadde", miktar: 12 }],
    ["mal_girisi_ekle", { sube, hammadde: "Deneme hammadde", miktar: 3 }],
    ["vardiya_hucre_yaz", { sube, kisi, gunler: [{ gun: addDays(k.bugun, 1), metin: "10-18" }] }],
    ["vardiya_hafta_yaz", { sube, kisiler: [{ kisi, gunler: [{ gun: addDays(k.bugun, 2), metin: "11-19" }] }] }],
    ["vardiya_hafta_kopyala", { sube, kaynakHafta: k.bugun, hedefHafta: addDays(k.bugun, 7) }],
    ["vardiya_gun_bosalt", { sube, gun: k.bugun }],
    ["kasadan_cikan_ekle", { sube, tur: "harcama", tutar: 33, yer: "Migros", aciklama: "buz", belge: "fis", harcamalaraYaz: false }],
    ["harcama_ekle", { sube, kategori: "Deneme gideri", tutar: 44, tarih: k.bugun, aciklama: "deneme harcama" }],
    ["zayi_ikram_ekle", { sube, tur: "zayi", hammadde: "Deneme hammadde", miktar: 2 }],
  ];

  test("açık dokuz kartın hepsi: kartın şubesi kişinin kapsamından çıkınca onay reddedilir, hiçbir şey yazılmaz, kart beklemede kalır; okuma ve Vazgeç \"bulunamadı\"", async () => {
    const kartlar = KARTLAR("Marina", "Ayşe Marinalı");
    assert.deepEqual(kartlar.map(([ad]) => ad).sort(), [...SINIRLI_ARACLAR].filter(isOpName).sort(), "açık her kart sınanıyor");
    for (const [ad, girdi] of kartlar) {
      await kapsam(["tuzla", "marina", "online"]);
      const kart = await ac(ad, girdi);
      const once = [await yazilan(), await satir(kart.id)];
      for (const kalan of [["tuzla"], ["tuzla", "online"]]) {
        await kapsam(kalan);
        const r = await onayla(kart.id);
        assert.deepEqual([r.status, r.message, r.undoUntil, r.current, r.ikinci], ["refused", KAYIT, null, undefined, undefined], `${ad} ${kalan.join("+")}`);
        assert.deepEqual([(await oku(kart.id)).message, (await vazgec(kart.id)).message], [YOK, YOK], ad);
      }
      assert.deepEqual([await yazilan(), await satir(kart.id)], once, `${ad}: hiçbir şey değişmedi`);
    }
    // Olumlu denetim: kapsam geri gelince aynı kart okunur ve onaylanır
    await kapsam(["tuzla", "marina", "online"]);
    const kart = await ac("zayi_ikram_ekle", { sube: "Marina", tur: "zayi", hammadde: "Deneme hammadde", miktar: 2, neden: "olumlu" });
    await kapsam(["tuzla"]);
    assert.equal((await onayla(kart.id)).message, KAYIT);
    await kapsam(["tuzla", "marina", "online"]);
    assert.equal((await oku(kart.id)).current?.status, "pending");
    assert.equal((await onayla(kart.id)).status, "done");
    assert.deepEqual((await k.db.select().from(s.wasteEntries).where(eq(s.wasteEntries.reason, "olumlu"))).map((x) => x.branchId), ["marina"]);
    // Yapılmış kartın saklı iletisi de görünmez
    await kapsam(["tuzla"]);
    assert.deepEqual([(await oku(kart.id)).message, (await onayla(kart.id)).message, (await onayla(kart.id)).current], [YOK, KAYIT, undefined]);
  });

  test("sınırsızken açılan kapalı iş: onay bayatlık iletisini (güncel katalog fiyatını) söylemez, plan belirsize düşmez; hesap açılınca kart yaşar", async () => {
    const fiyat = (await k.db.select({ v: s.ingredients.packagePrice }).from(s.ingredients).where(eq(s.ingredients.name, "Deneme hammadde")))[0].v;
    await kapsam(null);
    const kart = await ac("hammadde_fiyati_degistir", { hammadde: "Deneme hammadde", paketFiyati: 50 });
    try {
      await k.db.update(s.ingredients).set({ packagePrice: 777.77 }).where(eq(s.ingredients.name, "Deneme hammadde"));
      await kapsam(["tuzla"]);
      const r = await onayla(kart.id);
      assert.deepEqual([r.status, r.message], ["refused", ISLETME]);
      assert.doesNotMatch(JSON.stringify([r, await oku(kart.id), await vazgec(kart.id)]), /777|Deneme hammadde/);
      assert.equal((await satir(kart.id)).status, "pending");
      await kapsam(null);
      assert.match((await onayla(kart.id)).message, /777,77/, "olumlu denetim: sınırsızda bayatlık iletisi");
    } finally {
      await k.db.update(s.ingredients).set({ packagePrice: fiyat }).where(eq(s.ingredients.name, "Deneme hammadde"));
    }
  });

  test("Geri al: sınırlıyken reddedilir, hak durur; hesap yeniden açılınca geri alınır", async () => {
    await kapsam(null);
    const kart = await ac("urun_fiyati_degistir", { urun: "Deneme latte", yeniFiyat: 300 });
    assert.equal((await onayla(kart.id)).status, "done");
    const once = await satir(kart.id);
    await kapsam(["tuzla"]);
    const r = await geriAl(kart.id);
    assert.deepEqual([r.status, r.message, r.current], ["refused", ISLETME, undefined]);
    assert.deepEqual(await satir(kart.id), once);
    await kapsam(null);
    assert.equal((await geriAl(kart.id)).status, "undone");
    // Açık kartın Geri al'ı da şubesine bakar
    await kapsam(["tuzla", "marina", "online"]);
    const vardiya = await ac("vardiya_hucre_yaz", { sube: "Marina", kisi: "Ayşe Marinalı", gunler: [{ gun: addDays(k.bugun, 1), metin: "10-18" }] });
    assert.equal((await onayla(vardiya.id)).status, "done");
    await kapsam(["tuzla"]);
    const yazili = await yazilan();
    assert.deepEqual([(await geriAl(vardiya.id)).message, await yazilan(), (await satir(vardiya.id)).status], [KAYIT, yazili, "done"]);
    await kapsam(["tuzla", "marina", "online"]);
    assert.equal((await geriAl(vardiya.id)).status, "undone");
  });

  test("işletme geneli harcama kartı: yalnız işletme geneli kişininken onaylanır", async () => {
    const acKart = () => ac("harcama_ekle", { sube: "işletme geneli", kategori: "Deneme gideri", tutar: 55, tarih: k.bugun, aciklama: "genel harcama" });
    await kapsam(["tuzla", "marina", "online"]);
    const kart = await acKart();
    await kapsam(["tuzla", "marina"]);
    const once = await yazilan();
    assert.equal((await onayla(kart.id)).status, "refused");
    assert.equal(await yazilan(), once);
    await kapsam(["tuzla", "marina", "online"]);
    assert.equal((await onayla(kart.id)).status, "done");
    assert.deepEqual((await k.db.select().from(s.expenseEntries).where(eq(s.expenseEntries.description, "genel harcama"))).map((x) => x.branchId), [null]);
  });

  test("çok adımlı plan: adımları onun şubesinde olsa da sınırlı yöneticide açılmaz, onaylanmaz, geri alınmaz; adımlar beklemede kalır", async () => {
    const adimlar = (sube: string, gun: number) => ({
      adimlar: [
        { islem: "vardiya_hucre_yaz", girdi: JSON.stringify({ sube, kisi: "Mehmet Tuzlalı", gunler: [{ gun: addDays(k.bugun, gun), metin: "10-18" }] }) },
        { islem: "zayi_ikram_ekle", girdi: JSON.stringify({ sube, tur: "zayi", hammadde: "Deneme hammadde", miktar: 1, neden: `plan${gun}` }) },
      ],
    });
    const planla = (girdi: unknown) => istek(() => plan.planSteps(me(), girdi, { scope: "hepsi" }));
    await kapsam(null);
    const kart = await planla(adimlar("Tuzla", 1));
    await kapsam(["tuzla"]);
    const once = [await yazilan(), await satir(kart.id), await k.db.select().from(s.assistantOps).where(eq(s.assistantOps.planId, kart.id))];
    const r = await onayla(kart.id);
    assert.deepEqual([r.status, r.message, r.steps], ["refused", KAPALI, undefined]);
    assert.deepEqual([(await oku(kart.id)).message, (await oku(kart.id)).steps, (await vazgec(kart.id)).message], [YOK, undefined, YOK]);
    assert.deepEqual([await yazilan(), await satir(kart.id), await k.db.select().from(s.assistantOps).where(eq(s.assistantOps.planId, kart.id))], once);
    const sayi = await planSayisi();
    assert.match((await hata(planla(adimlar("Tuzla", 2)))).message, new RegExp(KAPALI.slice(0, 30)));
    assert.equal(await planSayisi(), sayi);
    await kapsam(null);
    assert.equal((await onayla(kart.id)).status, "done", "olumlu denetim");
  });

  test("kart açan yolun kendisi kapıyı sorar: listede olmayan iş planOp'tan da açılmaz; ret, kaydı ve tutarı söylemez, plan satırı yazılmaz", async () => {
    await kapsam(["tuzla"]);
    const sayi = await planSayisi();
    for (const [ad, girdi, beklenen] of [
      ["hatirlatici_ekle", { baslik: "kapı denemesi", ilkTarih: addDays(k.bugun, 3), tekrar: "none", tur: "diger", sube: "Tuzla", tutar: 12 }, KAPALI],
      ["urun_fiyati_degistir", { urun: "Deneme latte", yeniFiyat: 99 }, ISLETME],
      ["hammadde_fiyati_degistir", { hammadde: "Deneme hammadde", paketFiyati: 1 }, ISLETME],
    ] as const)
      assert.equal((await hata(ac(ad, girdi))).message, beklenen, ad);
    assert.equal(await planSayisi(), sayi);
    // Olumlu denetim: açık iş aynı yoldan açılır
    assert.equal(((await ac("zayi_ikram_ekle", { sube: "Tuzla", tur: "zayi", hammadde: "Deneme hammadde", miktar: 1 })) as OpCard).branch, "Tuzla");
  });

  test("harcama kartı: işletme geneli kişinin değilse sözle, soru seçeneğiyle ve varsayılanla açılmaz; onunsa bugünkü gibi", async () => {
    const harcama = (sube?: string) => ac("harcama_ekle", { ...(sube ? { sube } : {}), kategori: "Deneme gideri", tutar: 44, tarih: k.bugun, aciklama: "B3" });
    type Soru = Error & { question?: { options: { label: string }[] } };
    for (const subeler of [["tuzla"], ["tuzla", "marina"], ["online"], ["nairobi"]]) {
      await kapsam(subeler);
      for (const soz of ["işletme geneli", "hepsi", "Tümü"]) {
        const e = await hata(harcama(soz));
        assert.equal(e.constructor.name === "QuestionError", false, `${subeler.join("+")} ${soz}`);
        assert.doesNotMatch(e.message, /Nairobi|Mombasa/, soz);
      }
    }
    await kapsam(["online"]);
    assert.equal((await hata(harcama())).constructor.name, "IsletmeGeneliRet");
    await kapsam(["tuzla", "marina"]);
    const soru = (await hata(harcama())) as Soru;
    assert.deepEqual(soru.question?.options.map((o) => o.label), ["Tuzla", "Marina"]);
    assert.doesNotMatch(soru.message, /işletme geneli/i);
    await kapsam(["tuzla"]);
    assert.equal((await harcama()).branch, "Tuzla");
    // Bütün Türk lirası şubeleri onun olan ve sınırsız yönetici: seçenek ve söz yerinde
    for (const genis of [["tuzla", "marina", "online"], null]) {
      await kapsam(genis);
      assert.deepEqual(((await hata(harcama())) as Soru).question?.options.map((o) => o.label), ["Tuzla", "Marina", "İşletme geneli"]);
      assert.equal((await harcama("işletme geneli")).branch, "İşletme geneli");
    }
    assert.equal((await k.db.select().from(s.expenseEntries).where(eq(s.expenseEntries.description, "B3")).orderBy(desc(s.expenseEntries.id))).length, 0);
  });
});
