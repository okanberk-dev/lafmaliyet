// Şubelerle sınırlı yöneticiye açık dokuz onay kartı, uçtan düğmeye (docs/ROLLER.md › Şubelerle sınırlı yönetici), gerçek Postgres'te: kart
// gerçek uçtan açılır, düğmeler gerçek sunucu eylemleridir (kendi oturumlarını ve tutucularını kurarlar); yalnız model sahte.
// Her kart: önizleme, düğmeden onay (iki kez sorulanda Onayla ve Kesin yap), yazılan satırın ve işlem geçmişinin şubesi, Geri al ya da
// "geri alınmaz"; başka şubenin adı ile var olmayan ad aynı reddi alır; öbür şubenin satırları değişince ve silinince bütün yanıtlar bayt
// bayt aynı. Kapının çekirdeği (kart açıkken daralan kapsam) tests/asistan-kapsam-onay-db.test.ts'te. Koşum:
//   TEST_DATABASE_URL=postgres://localhost/deneme npm run test:db -- tests/asistan-sinirli-kart-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { eq, gt, ne } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";

import { SINIRLI_ARACLAR } from "../src/lib/assistant/arac-kapsami";
import { isOpName } from "../src/lib/assistant/op-specs";
import type { OpOutcome } from "../src/lib/assistant/ops";
import { sinirMetin } from "../src/lib/assistant/sinir-metin";
import { addDays, shiftMonth } from "../src/lib/reminders";
import { nameRef } from "../src/lib/vardiya";
import { KAPSAM_METINLERI } from "../src/lib/yonetici-kapsami";
import * as s from "../src/server/db/schema";
import { type AsistanUcu, asistanUcu, kartOf } from "./helpers/asistan-ucu";
import { KAFE_MALZEMESI, type Supurme, supurmeKur } from "./helpers/panel-supurmesi";

const SUNUCU = process.env.YONETICI_KAPSAMI_TEST_DATABASE_URL;
const { isletme: ISLETME } = sinirMetin("tr");

/** Kartların yazdığı tablolar: silerken sırayla, yüklerken tersinden */
const TABLOLAR = { giderler: s.expenseEntries, kasa: s.cashOuts, zayi: s.wasteEntries, mal: s.stockEntries, vardiya: s.shifts, sayim: s.stockCounts } as const;
type Satir = Record<string, unknown> & { branchId: string | null };
type Resim = Record<keyof typeof TABLOLAR, Satir[]>;

describe("yazılı asistan şubelerle sınırlı yöneticide: dokuz kart", { skip: !SUNUCU && "YONETICI_KAPSAMI_TEST_DATABASE_URL yok" }, () => {
  let k: Supurme;
  let u: AsistanUcu;

  before(async () => {
    assert.ok(SUNUCU, "sunucu");
    k = await supurmeKur(SUNUCU, `lm_sinirli_kart_${process.pid}`);
    u = await asistanUcu(k);
    // Geçen ayın sayımı var: yeniden sayılınca kart geri alınabilir
    const [malzeme] = await k.db.select({ id: s.ingredients.id }).from(s.ingredients).where(eq(s.ingredients.name, KAFE_MALZEMESI));
    for (const branchId of ["tuzla", "marina"]) {
      await k.db.delete(s.stockCounts).where(eq(s.stockCounts.branchId, branchId));
      await k.db.insert(s.stockCounts).values({ month: gecenAy(), branchId, ingredientId: malzeme.id, qty: 41, factor: 1000 });
    }
    // Hesabı olmayan çalışanın anahtarı adından (nameRef): tohumunki ayrı, kopya kartı onu yazamazdı
    for (const [branchId, personName] of [["tuzla", "Tolga Er"], ["marina", "Pelin Ay"]] as const) await k.db.update(s.shifts).set({ personName, personRef: nameRef(personName) }).where(eq(s.shifts.branchId, branchId));
    for (const [name, branchId] of [["Ayşe Marinalı", "marina"], ["Mehmet Tuzlalı", "tuzla"]] as const) {
      const [x] = await k.db.insert(s.users).values({ name, email: `${branchId}-vardiya@ornek.com`, role: "staff", branchId, passwordHash: "x" }).returning({ id: s.users.id });
      for (const date of [k.bugun, addDays(k.bugun, -7)]) await k.db.insert(s.shifts).values({ date, branchId, personRef: `u:${x.id}`, userId: x.id, personName: name, kind: "work", startMin: 600, endMin: 900 });
    }
  });
  const gecenAy = () => shiftMonth(k.bugun.slice(0, 7), -1);
  after(async () => {
    u?.kapat();
    await k?.kapat();
  });

  /** Açık dokuz kart; "iki": iki kez sorulur, "geri": kartından geri alınır (ilk sayımda geri alınacak eski miktar yoktur) */
  const KARTLAR = (sube: string, kisi: string): [string, Record<string, unknown>, { iki: boolean; geri: boolean; tablo: keyof typeof TABLOLAR }][] => [
    ["sayim_miktari", { sube, hammadde: KAFE_MALZEMESI, miktar: 12 }, { iki: true, geri: false, tablo: "sayim" }],
    ["sayim_miktari", { sube, hammadde: KAFE_MALZEMESI, miktar: 12, ay: gecenAy() }, { iki: true, geri: true, tablo: "sayim" }],
    ["mal_girisi_ekle", { sube, hammadde: KAFE_MALZEMESI, miktar: 3 }, { iki: true, geri: false, tablo: "mal" }],
    ["vardiya_hucre_yaz", { sube, kisi, gunler: [{ gun: addDays(k.bugun, 1), metin: "10-18" }] }, { iki: true, geri: true, tablo: "vardiya" }],
    ["vardiya_hafta_yaz", { sube, kisiler: [{ kisi, gunler: [{ gun: addDays(k.bugun, 2), metin: "11-19" }] }] }, { iki: true, geri: true, tablo: "vardiya" }],
    ["vardiya_hafta_kopyala", { sube, kaynakHafta: k.bugun, hedefHafta: addDays(k.bugun, 7) }, { iki: true, geri: true, tablo: "vardiya" }],
    ["vardiya_gun_bosalt", { sube, gun: k.bugun }, { iki: true, geri: true, tablo: "vardiya" }],
    ["kasadan_cikan_ekle", { sube, tur: "harcama", tutar: 33, yer: "Migros", aciklama: "buz", belge: "fis", harcamalaraYaz: false }, { iki: true, geri: false, tablo: "kasa" }],
    ["harcama_ekle", { sube, kategori: "Deneme gideri", tutar: 44, tarih: k.bugun, aciklama: "deneme harcama" }, { iki: true, geri: false, tablo: "giderler" }],
    ["zayi_ikram_ekle", { sube, tur: "zayi", hammadde: KAFE_MALZEMESI, miktar: 2 }, { iki: false, geri: false, tablo: "zayi" }],
  ];

  const resim = async (): Promise<Resim> => Object.fromEntries(await Promise.all(Object.entries(TABLOLAR).map(async ([ad, t]) => [ad, (await k.db.select().from(t as PgTable)) as Satir[]]))) as Resim;
  /** Kimlik, zaman ve yazan dışında aynı satır aynı sayılır: geri alma satırı yeniden yazar */
  const oz = (r: Satir) => JSON.stringify(Object.fromEntries(Object.entries(r).filter(([a]) => !["id", "createdAt", "updatedAt", "updatedByName", "countedBy"].includes(a))));
  const fark = (a: Resim, b: Resim) =>
    (Object.keys(TABLOLAR) as (keyof typeof TABLOLAR)[]).flatMap((t) => {
      const [once, sonra] = [a[t].map(oz), b[t].map(oz)];
      return [...b[t].filter((r) => !once.includes(oz(r))), ...a[t].filter((r) => !sonra.includes(oz(r)))].map((satir) => ({ tablo: t, sube: satir.branchId }));
    });
  /** Tuzla'nın satırları ilk hâline döner (kartlar birbirinin önizlemesini değiştirmesin) */
  const geriYukle = async (r: Resim) => {
    const adlar = Object.keys(TABLOLAR) as (keyof typeof TABLOLAR)[];
    for (const t of adlar) await k.db.delete(TABLOLAR[t]).where(eq(TABLOLAR[t].branchId, "tuzla"));
    for (const t of [...adlar].reverse()) {
      const satirlar = r[t].filter((x) => x.branchId === "tuzla");
      if (satirlar.length) await k.db.insert(TABLOLAR[t] as typeof s.wasteEntries).values(satirlar as never);
    }
  };
  const ac = async (name: string, input: object, kisi: "t" | "n" = "t") => {
    // Kalan hak yanıtta yazar: her soru günün ilk sorusu
    await k.db.delete(s.aiCalls);
    const y = await u.kisi(kisi, [[{ name, input }]], { ek: { message: "ekle" } });
    assert.equal(y.status, 200, name);
    return { kart: kartOf(y), sonuc: y.sonuclar[0], olaylar: y.olaylar, konsol: y.konsol };
  };
  const bas = <T>(is: () => Promise<T>, kisi: "t" | "n" = "t") => k.kisiyle(kisi, {}, is);
  const sonKayit = async () => Math.max(0, ...(await k.db.select({ id: s.activityLog.id }).from(s.activityLog)).map((r) => r.id));
  const gecmis = (sonra: number) => k.db.select().from(s.activityLog).where(gt(s.activityLog.id, sonra));
  /** Koşumdan koşuma değişen: kartın ve satırların kimlikleri */
  const kimliksiz = (v: unknown) => JSON.stringify(v).replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "#").replace(/"(?:anahtar)":"[^"]+"/g, '"anahtar":"#"');

  /** Dokuz kartın bütün yanıtları: kart, modele giden özet, düğmelerin dönüşleri */
  const zincir = async () => {
    const ilk = await resim();
    const yanitlar: Record<string, unknown> = {};
    for (const [arac, girdi, { iki, geri, tablo }] of KARTLAR("Tuzla", "Mehmet Tuzlalı")) {
      const ad = `${arac}${"ay" in girdi ? " (yeniden)" : ""}`;
      const { kart, sonuc, olaylar, konsol } = await ac(arac, girdi);
      assert.ok(kart, `${ad}: kart açılmadı: ${sonuc.metin} ${konsol}`);
      assert.deepEqual([kart.branch, kart.sinif, kart.undoable], ["Tuzla", iki ? "ikiKez" : "birKez", geri], ad);
      const once = { resim: await resim(), kayit: await sonKayit() };
      assert.deepEqual(fark(ilk, once.resim), [], `${ad}: kart açmak hiçbir şey yazmaz`);

      const birinci = await bas(() => u.dugmeler.bas(kart.id));
      if (iki) {
        assert.ok(birinci.ikinci, `${ad}: ikinci soru: ${birinci.message}`);
        assert.deepEqual([birinci.status, fark(once.resim, await resim()), (await gecmis(once.kayit)).length], ["refused", [], 0], `${ad}: birinci onay hiçbir şey yazmaz`);
      } else assert.equal(birinci.status, "done", ad);
      const sonucu = iki ? await bas(() => u.dugmeler.onayla(kart.id)) : birinci;
      assert.deepEqual([sonucu.status, sonucu.verify, sonucu.undoUntil !== null], ["done", undefined, geri], `${ad}: ${sonucu.message}`);
      const yazilan = fark(once.resim, await resim());
      assert.ok(yazilan.length > 0 && yazilan.every((x) => x.tablo === tablo && x.sube === "tuzla"), `${ad}: ${JSON.stringify(yazilan)}`);
      const kayitlar = await gecmis(once.kayit);
      assert.ok(kayitlar.length > 0 && kayitlar.every((x) => x.branchId === "tuzla" && x.userId === k.ids.t && x.via?.startsWith("asistan")), `${ad}: işlem geçmişi ${JSON.stringify(kayitlar)}`);

      const okunan = await bas(() => u.dugmeler.oku(kart.id));
      assert.equal((okunan.current ?? okunan).status, "done", ad);
      const geriAlinan = await bas(() => u.dugmeler.geriAl(kart.id));
      if (geri) {
        assert.deepEqual([geriAlinan.status, fark(ilk, await resim())], ["undone", []], `${ad}: ${geriAlinan.message}`);
        assert.ok((await gecmis(once.kayit)).every((x) => x.branchId === "tuzla"), `${ad}: geri almanın kaydı`);
      } else assert.deepEqual([geriAlinan.status, fark(once.resim, await resim()).length], ["refused", yazilan.length], `${ad}: ${geriAlinan.message}`);
      await geriYukle(ilk);
      yanitlar[ad] = { kart, sonuc, olaylar, birinci, sonucu, okunan, geriAlinan };
    }
    return yanitlar;
  };

  test("açık her kart tabloda; hiçbiri \"hemen\" sınıfında değil", async () => {
    const { tabloSinifi } = await import("../src/lib/assistant/sorma-sinifi");
    const acik = [...SINIRLI_ARACLAR].filter(isOpName).sort();
    assert.deepEqual([...new Set(KARTLAR("Tuzla", "x").map(([ad]) => ad))].sort(), acik);
    for (const ad of acik) assert.ok(["birKez", "ikiKez"].includes(tabloSinifi(ad)), `${ad}: ${tabloSinifi(ad)}`);
  });

  test("dokuz kart uçtan ve düğmeden: önizleme, onay, yazım ve işlem geçmişi yalnız kendi şubesinde, Geri al; öbür şubenin satırları değişince ve silinince bütün yanıtlar bayt bayt aynı", async () => {
    const once = await zincir();
    assert.doesNotMatch(JSON.stringify(once), /marina|nairobi|mombasa|IZ-GENEL/i);
    for (const b of ["marina", "nairobi", "mombasa"]) {
      await k.db.update(s.wasteEntries).set({ qty: 91, reason: "IZ-degisti" }).where(eq(s.wasteEntries.branchId, b));
      await k.db.update(s.stockEntries).set({ qty: 91 }).where(eq(s.stockEntries.branchId, b));
      await k.db.update(s.stockCounts).set({ qty: 91 }).where(eq(s.stockCounts.branchId, b));
      await k.db.update(s.shifts).set({ startMin: 480, endMin: 1380 }).where(eq(s.shifts.branchId, b));
      await k.db.insert(s.cashOuts).values({ branchId: b, date: k.bugun, amount: 33, kind: "harcama", store: "Migros", description: "buz", docType: "fis", createdByName: "x" });
    }
    const [kategori] = await k.db.select({ id: s.expenseCategories.id }).from(s.expenseCategories).where(eq(s.expenseCategories.name, "Deneme gideri"));
    await k.db.insert(s.expenseEntries).values({ branchId: "marina", date: k.bugun, categoryId: kategori.id, amount: 44, description: "deneme harcama", createdBy: "x" });
    const degisti = await zincir();
    for (const t of Object.values(TABLOLAR)) await k.db.delete(t).where(ne(t.branchId, "tuzla"));
    const silindi = await zincir();
    for (const ad of Object.keys(once)) {
      assert.equal(kimliksiz(degisti[ad]), kimliksiz(once[ad]), `${ad}: değişince`);
      assert.equal(kimliksiz(silindi[ad]), kimliksiz(once[ad]), `${ad}: silinince`);
    }
  });

  test("başka şubenin adı, kimliği ve çalışanı ile var olmayanlar aynı reddi alır; kart açılmaz, hiçbir şey yazılmaz", async () => {
    const once = [await resim(), (await k.db.select().from(s.assistantOps)).length];
    const ret = async (sube: string) => {
      const out: string[] = [];
      for (const [ad, girdi] of KARTLAR(sube, "Mehmet Tuzlalı")) {
        const { kart, sonuc } = await ac(ad, girdi);
        assert.ok(!kart && sonuc.hata, `${ad} ${sube}: ${sonuc.metin}`);
        out.push(sonuc.metin);
      }
      return out;
    };
    // Ret yalnız yazılan adı ve kişinin kendi şubelerini anar
    for (const sube of ["Kadıköy", "Marina", "marina", "Nairobi", "Mar"]) for (const m of await ret(sube)) assert.equal(m, `Şube bulunamadı: “${sube}”. Şubeler: Tuzla.`);
    // Kendi şubesinde öbür şubenin çalışanı: var olmayan adın yanıtı
    for (const ad of ["vardiya_hucre_yaz", "vardiya_hafta_yaz"]) {
      const sor = async (kisi: string) => {
        const { kart, sonuc } = await ac(ad, KARTLAR("Tuzla", kisi).find(([x]) => x === ad)![1]);
        assert.equal(kart, undefined, `${ad} ${kisi}`);
        return sonuc.metin.replaceAll(kisi, "#");
      };
      assert.equal(await sor("Ayşe Marinalı"), await sor("Zeynep Olmayan"), ad);
    }
    assert.deepEqual([await resim(), (await k.db.select().from(s.assistantOps)).length], once);
  });

  test("sınırsızken açılan kart, hesap sınırlanınca düğmede: kapalı iş ve başka şube reddedilir, kart beklemede kalır; kendi şubesindeki açık iş yapılır", async () => {
    const kartlar: [string, object, string | null][] = [
      ["hammadde_fiyati_degistir", { hammadde: KAFE_MALZEMESI, paketFiyati: 50 }, ISLETME],
      ["zayi_ikram_ekle", { sube: "Marina", tur: "zayi", hammadde: KAFE_MALZEMESI, miktar: 2, neden: "daralan" }, KAPSAM_METINLERI.tr.KAYIT],
      ["zayi_ikram_ekle", { sube: "Tuzla", tur: "zayi", hammadde: KAFE_MALZEMESI, miktar: 2, neden: "daralan" }, null],
    ];
    const satir = async (id: string) => (await k.db.select().from(s.assistantOps).where(eq(s.assistantOps.id, id)))[0];
    for (const [ad, girdi, ret] of kartlar) {
      await u.kapsam("n", null);
      const { kart, sonuc } = await ac(ad, girdi, "n");
      assert.ok(kart, `${ad}: ${sonuc.metin}`);
      await u.kapsam("n", ["tuzla"]);
      const once = [await resim(), await satir(kart.id)];
      const y = await bas(() => u.dugmeler.onayla(kart.id), "n");
      if (ret === null) {
        assert.equal(y.status, "done", y.message);
        continue;
      }
      assert.deepEqual([y.status, y.message, y.current], ["refused", ret, undefined], ad);
      for (const is of [u.dugmeler.oku, u.dugmeler.vazgec, u.dugmeler.geriAl]) assert.equal((await bas((): Promise<OpOutcome> => is(kart.id), "n")).status, "refused", ad);
      assert.deepEqual([await resim(), await satir(kart.id)], once, `${ad}: hiçbir şey değişmedi`);
    }
    assert.deepEqual((await k.db.select().from(s.wasteEntries).where(eq(s.wasteEntries.reason, "daralan"))).map((r) => r.branchId), ["tuzla"]);
    await u.kapsam("n", ["tuzla", "marina", "online"]);
  });
});
