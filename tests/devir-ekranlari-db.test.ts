// Seviye 4'ün ekranları (docs/MAGAZA-STOK.md › Deneme sürerken uyarı), sayfaların sunucu çizimiyle, gerçek Postgres'te ve iki
// dilde: sayımın onayı, denemede uygulanan belge, kasanın devri yolda ve gerçek stok olan belge; Stok özeti; seviye 3'teki kasada
// önceki cümleler; sayana (kör sayım) hiçbiri. Açılış sayımı olarak işaretleme kartı yalnız yöneticide.
//
// DEVIR_EKRANLARI_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/devir-ekranlari-db.test.ts

import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import type { ReactElement } from "react";

import { denemeUyarisiMetni } from "../src/lib/perakende/deneme-uyarisi-metin";
import { fisMetinleri } from "../src/lib/perakende/mal-kabul-metin";
import { sayimMetinleri } from "../src/lib/perakende/sayim-metin";
import { onayMetinleri } from "../src/lib/perakende/sayim-onay-metin";
import { devirSeviyesinde } from "../src/lib/perakende/stok-kasa";
import * as s from "../src/server/db/schema";
import { girisYap, KENYA, kur, type Ortam } from "./helpers/para-altin-db";
import { ciz, istemciKancalari, metin } from "./helpers/sunucu-cizimi";

const SERVER_URL = process.env.DEVIR_EKRANLARI_TEST_DATABASE_URL;
const DB_NAME = `laffogato_devir_ekran_${process.pid}`;
const N = KENYA.id;
const DILLER = ["tr", "en"] as const;
const GERCEK_AN = new Date("2026-11-20T09:00:00Z");

describe("seviye 4'ün ekranları, veritabanında", { skip: !SERVER_URL && "DEVIR_EKRANLARI_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  let kasa: typeof import("../src/server/perakende/stok-kasa");
  const kisi = { yonetici: 0, mudur: 0, personel: 0 };
  let urun = 0;
  let surum = 0;

  before(async () => {
    o = await kur(SERVER_URL!, DB_NAME, "verili");
    await o.db.update(s.branches).set({ features: ["stok", "sayim", "malkabul"] }).where(eq(s.branches.id, N));
    kisi.yonetici = o.users.admin;
    for (const [ad, role] of [["mudur", "manager"], ["personel", "staff"]] as const)
      kisi[ad] = (await o.db.insert(s.users).values({ name: ad, email: `devir-${ad}@ornek.com`, role, branchId: N, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
    urun = (await o.db.insert(s.perakendeUrunler).values({ branchId: N, ad: "Tea Towel", barkod: "8680000000013", fiyat: 500_00 }).returning({ id: s.perakendeUrunler.id }))[0].id;
    kasa = await import("../src/server/perakende/stok-kasa");
    istemciKancalari("/panel/magaza/sayim");
  });
  after(async () => {
    await o?.kapat();
  });
  // Yalnız bu testin geçici veritabanında
  beforeEach(async () => {
    await o.db.execute(sql`truncate magaza_stok_belgeleri cascade`);
    await o.db.delete(s.magazaStokOzetleri);
    await kasa.noteKasaStok(o.db, N, 4);
  });

  const belge = async (ek: Partial<typeof s.magazaStokBelgeleri.$inferInsert> = {}): Promise<number> => {
    const tur = ek.tur ?? "sayim";
    const an = new Date("2026-11-10T09:00:00Z");
    const [b] = await o.db
      .insert(s.magazaStokBelgeleri)
      .values({
        branchId: N, tur, durum: "uygulandi", surum: ++surum, egitim: true, acanId: kisi.mudur, acildiAt: an, onaylandiAt: an, onaylayanAdi: "Wanjiru", uygulandiAt: an, sonucAt: an,
        ...(tur === "sayim" ? { kapsam: "tam", sayilmayanlar: "degistirme" as const, bittiAt: an } : { kaynakTur: "ithalat", kaynakNo: `C-${surum}` }),
        ...ek,
      } as typeof s.magazaStokBelgeleri.$inferInsert)
      .returning({ id: s.magazaStokBelgeleri.id });
    await o.db.insert(s.magazaStokBelgeSatirlari).values({ belgeId: b.id, urunId: urun, sayilan: 5, ...(tur === "sayim" ? { beklenen: 3, fark: 2 } : {}) });
    return b.id;
  };
  const INCELEMEDE = { durum: "incelemede", onaylandiAt: null, onaylayanAdi: null, uygulandiAt: null, sayilmayanlar: null };
  /** Sayfanın sunucu çizimi: kişinin dilinde, ekran okuyucunun okuduğu metinle */
  const ekran = async (hangi: "sayim" | "sayimlar" | "sayimDosya" | "malKabul" | "malKabuller" | "stok", dil: (typeof DILLER)[number], kim: number, id = 0) => {
    await o.db.update(s.users).set({ locale: dil }).where(eq(s.users.id, kim));
    await girisYap(o, kim, N);
    const params = Promise.resolve({ id: String(id) });
    const searchParams = Promise.resolve({});
    const agac =
      hangi === "sayim"
        ? (await import("../src/app/panel/magaza/sayim/[id]/page")).default({ params, searchParams })
        : hangi === "sayimDosya"
          ? (await import("../src/app/panel/magaza/sayim/[id]/dosya/page")).default({ params, searchParams })
          : hangi === "sayimlar"
            ? (await import("../src/app/panel/magaza/sayim/page")).default()
            : hangi === "malKabul"
              ? (await import("../src/app/panel/magaza/_fis/belge")).FisBelgeSayfasi({ tur: "mal_kabul", params })
              : hangi === "malKabuller"
                ? (await import("../src/app/panel/magaza/_fis/liste")).FisListesiSayfasi({ tur: "mal_kabul" })
                : (await import("../src/app/panel/magaza/stok/page")).default({ params, searchParams } as never);
    const html = await ciz(agac as ReactElement);
    return { html, yazi: metin(html).replace(/\s+/g, " ") };
  };
  const var_ = (yazi: string, olan: string[], olmayan: string[], ad: string) => {
    for (const x of olan) assert.ok(yazi.includes(x), `${ad}: olmalı: ${x}\n${yazi.slice(0, 1500)}`);
    for (const x of olmayan) assert.equal(yazi.includes(x), false, `${ad}: olmamalı: ${x}`);
  };

  test("kasa denemede: onay ve belge seviye 4'te kalır, seviye 3'te (ya da duyuru 3'e indirilince) bekleyin der; Stok özeti yalnız seviye 3'te uyarır; sayan hiçbirini görmez", async () => {
    const sayim = await belge(INCELEMEDE);
    const kabul = await belge({ tur: "mal_kabul" });
    for (const dil of DILLER) {
      const m = denemeUyarisiMetni(dil);
      const om = onayMetinleri(dil);
      for (const seviye of [4, 3]) {
        await kasa.noteKasaStok(o.db, N, seviye);
        const y = { sayim: (await ekran("sayim", dil, kisi.mudur, sayim)).yazi, kabul: (await ekran("malKabul", dil, kisi.mudur, kabul)).yazi, stok: (await ekran("stok", dil, kisi.mudur)).yazi };
        if (devirSeviyesinde(seviye)) {
          var_(y.sayim, [m.uyari.kalir], [m.uyari.bekle, om.egitimUyarisi], `${dil} sayım ${seviye}`);
          var_(y.kabul, [m.belge, m.belgeKalir], [m.uyari.bekle, m.uyari.kalir, m.yolda, fisMetinleri(dil).egitimNotu], `${dil} mal kabul ${seviye}`);
          var_(y.stok, [], [m.uyari.bekle, m.uyari.kalir], `${dil} stok ${seviye}`);
        } else {
          var_(y.sayim, [m.uyari.bekle, om.egitimUyarisi], [m.uyari.kalir], `${dil} sayım ${seviye}`);
          var_(y.kabul, [m.belge, m.uyari.bekle], [m.belgeKalir, m.yolda], `${dil} mal kabul ${seviye}`);
          var_(y.stok, [m.uyari.bekle], [m.uyari.kalir], `${dil} stok ${seviye}`);
        }
      }
      // Listede de "Eğitimde uygulandı": sayım mal kabulle aynı sözle; sayan yalnız "Uygulandı" görür
      const egitimde = fisMetinleri(dil).durum.uygulandi_egitim;
      const uygulanan = await belge();
      const satir = async (kim: number) => metin(new RegExp(`data-sayim-satiri="${uygulanan}"[\\s\\S]*?</li>`).exec((await ekran("sayimlar", dil, kim)).html)?.[0] ?? "");
      assert.ok((await satir(kisi.mudur)).includes(egitimde), `${dil} sayım listesi`);
      assert.ok((await ekran("malKabuller", dil, kisi.mudur)).yazi.includes(egitimde), `${dil} mal kabul listesi`);
      var_(await satir(kisi.personel), [sayimMetinleri(dil).durum.uygulandi], [egitimde], `${dil} sayanın listesi`);
      // Sayımın kendi sayfasının ve dosya sayfasının başlığı da listeyle aynı söz
      const sm = sayimMetinleri(dil);
      var_((await ekran("sayim", dil, kisi.mudur, uygulanan)).yazi, [`${egitimde} · ${sm.acildi}`], [], `${dil} sayımın başlığı`);
      var_((await ekran("sayim", dil, kisi.personel, uygulanan)).yazi, [`${sm.durum.uygulandi} · ${sm.acildi}`], [egitimde], `${dil} sayanın başlığı`);
      var_((await ekran("sayimDosya", dil, kisi.mudur, uygulanan)).yazi, [`${sm.belgeAdi(uygulanan)} · ${egitimde}`], [], `${dil} dosya sayfası`);
      for (const seviye of [3, 4]) {
        await kasa.noteKasaStok(o.db, N, seviye);
        const sayan = await ekran("sayim", dil, kisi.personel, sayim);
        var_(sayan.yazi, [], [m.uyari.bekle, m.uyari.kalir, om.egitimUyarisi], `${dil} sayan ${seviye}`);
        assert.doesNotMatch(sayan.html, /data-deneme-uyarisi|data-gercek-oldu/);
      }
    }
  });

  test("kasa gerçek kullanımda: devir yoldayken yeniden girmeyin; gerçek olunca Uygulandı ve tarihli not; temiz başlangıçta ve seviye 3'te önceki not", async () => {
    const sayim = await belge();
    const kabul = await belge({ tur: "mal_kabul" });
    await o.db.insert(s.magazaStokOzetleri).values({ branchId: N, egitim: false, an: new Date("2026-11-12T09:00:00Z"), neden: "gun_sonu", bakiyeler: [], kasaKimligi: "KASA-nairobi-A1", anahtar: "ozet-devir-ekran-1" } as typeof s.magazaStokOzetleri.$inferInsert);
    const not = { tr: "Deneme sırasında girildi, 20 Kas 2026 tarihinden beri gerçek stok", en: "Entered during the trial, real stock since 20 Nov 2026" };
    for (const dil of DILLER) {
      const m = denemeUyarisiMetni(dil);
      const eski = fisMetinleri(dil).egitimNotu;
      for (const [hangi, id] of [["sayim", sayim], ["malKabul", kabul]] as const) var_((await ekran(hangi, dil, kisi.mudur, id)).yazi, [m.yolda], [m.belge, m.uyari.kalir, m.uyari.bekle, eski], `${dil} ${hangi} yolda`);
      await kasa.noteKasaStok(o.db, N, 3);
      var_((await ekran("malKabul", dil, kisi.mudur, kabul)).yazi, [eski], [m.yolda, m.belgeKalir], `${dil} seviye 3`);
      await kasa.noteKasaStok(o.db, N, 4);
    }
    // Kasanın devri geldi
    await o.db.update(s.magazaStokBelgeleri).set({ egitim: false, gercekOlduAt: GERCEK_AN });
    for (const dil of DILLER) {
      const m = denemeUyarisiMetni(dil);
      for (const [hangi, id] of [["sayim", sayim], ["malKabul", kabul], ["sayimlar", 0], ["malKabuller", 0]] as const) {
        const e = await ekran(hangi, dil, kisi.mudur, id);
        var_(e.yazi, [not[dil], dil === "tr" ? "Uygulandı" : "Applied"], [m.yolda, m.belge, dil === "tr" ? "Eğitimde uygulandı" : "Applied in training"], `${dil} ${hangi} gerçek`);
      }
      for (const [hangi, id] of [["sayim", sayim], ["sayimlar", 0]] as const) assert.doesNotMatch((await ekran(hangi, dil, kisi.personel, id)).html, /data-gercek-oldu/, `${dil} sayan ${hangi}`);
    }
    // Temiz başlangıç: denemede uygulanıp kalmayan belge
    await o.db.update(s.magazaStokBelgeleri).set({ egitim: true, gercekOlduAt: null });
    await o.db.insert(s.magazaStokOzetleri).values({ branchId: N, egitim: true, an: new Date("2026-11-11T09:00:00Z"), neden: "deneme_bitti", bakiyeler: null, kasaKimligi: "KASA-nairobi-A1", anahtar: "ozet-devir-ekran-2" } as typeof s.magazaStokOzetleri.$inferInsert);
    for (const dil of DILLER) var_((await ekran("malKabul", dil, kisi.mudur, kabul)).yazi, [fisMetinleri(dil).egitimNotu], [denemeUyarisiMetni(dil).yolda], `${dil} temiz başlangıç`);
  });

  test("açılış sayımı olarak işaretleme kartı: yalnız yöneticide, yalnız açılış sayımı yokken", async () => {
    const id = await belge({ egitim: false });
    for (const dil of DILLER) {
      const m = sayimMetinleri(dil).acilisIsareti;
      var_((await ekran("sayim", dil, kisi.yonetici, id)).yazi, [m.uyari, m.cevir], [sayimMetinleri(dil).acilisDegil.uyari], `${dil} yönetici`);
      for (const kim of [kisi.mudur, kisi.personel]) var_((await ekran("sayim", dil, kim, id)).yazi, [], [m.uyari, m.cevir], `${dil} başkası`);
    }
    await o.db.update(s.magazaStokBelgeleri).set({ acilis: true });
    assert.doesNotMatch((await ekran("sayim", "tr", kisi.yonetici, id)).html, /data-acilis-uyarisi/);
  });
});
