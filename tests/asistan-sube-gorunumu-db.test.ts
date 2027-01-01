// "Marina'yı göster" kartı (docs/ASISTAN-ISLEMLER.md § 2.9): panelin şube görünümü çerezini, şube seçicisinin eylemiyle değiştirir.
// Açık söylendiyse hemen, belirsizse aday listesi; kişinin göremediği şubeye geçilmez; Geri al önceki görünüme döner; sesle yapılmaz
// ve çok adımlı plana girmez. Oturum, next/cache ve çerez kavanozu taklit edilir; veri yazılmadığı için tablolar hep aynı kalır.
//
// ASISTAN_TEST_DATABASE_URL verilmezse atlanır. Çalıştırma: npm run test:db -- tests/asistan-sube-gorunumu-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { beforeEach, describe, test } from "node:test";

import { eq } from "drizzle-orm";

import { KartReddi } from "../src/lib/assistant/ask";
import { onizlemeMetin } from "../src/lib/assistant/onizleme-metin";
import { ALL_BRANCHES, BRANCH_COOKIE } from "../src/lib/branches";
import * as s from "../src/server/db/schema";
import { kartTezgahi } from "./helpers/kart-db";

const URL_ = process.env.ASISTAN_TEST_DATABASE_URL;

/** İsteğin çerez kavanozu; eylemin yazdığı son seçenekler de durur */
const kavanoz = new Map<string, string>();
const yazilan: { ad: string; deger: string; secenek: Record<string, unknown> }[] = [];
{
  const require = createRequire(import.meta.url);
  // Her okumada yeni kap: oturum okuması kaba göre hatırlanır (istek-kullanicisi.ts), kişi değişince eskisi kalmamalı
  const jar = () => ({
    get: (ad: string) => (kavanoz.has(ad) ? { name: ad, value: kavanoz.get(ad)! } : undefined),
    set: (ad: string, deger: string, secenek: Record<string, unknown>) => {
      yazilan.push({ ad, deger, secenek });
      kavanoz.set(ad, deger);
    },
  });
  const p = require.resolve("next/headers");
  require.cache[p] = { id: p, filename: p, loaded: true, exports: { cookies: async () => jar(), headers: async () => new Headers() } } as unknown as NodeJS.Module;
}
const secili = () => kavanoz.get(BRANCH_COOKIE) ?? null;
const sec = (sube: string) => void kavanoz.set(BRANCH_COOKIE, sube);

describe("panelin şube görünümü kartı: veritabanında", { skip: !URL_ && "ASISTAN_TEST_DATABASE_URL yok" }, () => {
  const x = kartTezgahi({
    ad: "asistan_gorunum",
    url: URL_,
    now: "2026-12-18T12:00:00+03:00",
    bosalt: "reminders",
    tablolar: async () => ({ cerez: secili(), subeler: await x.t.db.select().from(s.branches).orderBy(s.branches.id) }),
  });
  const { ac, onayla, geriAl, acilmaz, satirlari } = x;
  const arac = "sube_gorunumu" as const;
  const red = onizlemeMetin.tr.red;
  const planlar = async () => (await x.t.db.select({ id: s.assistantOps.id }).from(s.assistantOps)).length;
  const etkin = (id: string, active: boolean) => x.t.db.update(s.branches).set({ active }).where(eq(s.branches.id, id));

  beforeEach(() => {
    kavanoz.clear();
    yazilan.length = 0;
    sec("tuzla");
  });

  test("açık söylenen şube hemen: kart çerezi yazmaz, kendiliğinden onay yazar ve tutar; Geri al önceki görünüm", async () => {
    const k = await ac(arac, { sube: "Marina" }, { soz: "Marina'yı göster" });
    assert.deepEqual([k.sinif, k.neden], ["hemen", undefined]);
    assert.equal(k.title, "Panelde Marina gösterilecek");
    assert.deepEqual(satirlari(k), ["Şube görünümü: Tuzla → Marina"]);
    assert.deepEqual([k.undoable, k.effects, k.gorunum], [true, [], { once: "tuzla", sonra: "marina" }]);
    assert.equal(secili(), "tuzla", "kart hiçbir şey yazmaz");

    const out = await onayla(k, { istek: { niyet: "kendiliginden", kanal: "ekran" } });
    assert.deepEqual([out.status, out.message, out.verify], ["done", "Panelde Marina gösteriliyor.", undefined]);
    assert.equal(secili(), "marina");
    // Şube seçicisinin eylemi: aynı ad, aynı güvenlik seçenekleri
    assert.deepEqual(yazilan.map((y) => [y.ad, y.secenek.httpOnly, y.secenek.sameSite, y.secenek.path]), [[BRANCH_COOKIE, true, "lax", "/"]]);
    assert.deepEqual(await x.gecmis(), [], "veri değişmedi: işlem geçmişine satır yazılmaz, seçicideki gibi");

    const g = await geriAl(k);
    assert.deepEqual([g.status, g.message, secili()], ["undone", "Panel yeniden Tuzla görünümünde.", "tuzla"]);
    assert.notEqual((await geriAl(k)).status, "undone");
  });

  test("\"Bütün şubelere geç\" hemen; kişinin söylediği ad aranır, modelin yazdığı değil", async () => {
    for (const [sube, soz] of [["Tümü", "bütün şubelere geç"], ["bütün şubeler", "tüm şubeleri göster"], ["all branches", "show all branches"]] as const) {
      sec("tuzla");
      const k = await ac(arac, { sube }, { soz });
      assert.deepEqual([k.sinif, k.gorunum?.sonra], ["hemen", ALL_BRANCHES], soz);
      assert.deepEqual(satirlari(k), ["Şube görünümü: Tuzla → Bütün şubeler"]);
      assert.equal((await onayla(k)).status, "done");
      assert.equal(secili(), ALL_BRANCHES);
      await geriAl(k);
      assert.equal(secili(), "tuzla");
    }
    sec(ALL_BRANCHES);
    const geri = await ac(arac, { sube: "Tuzla" }, { soz: "Tuzla'ya dön", kapsam: ALL_BRANCHES });
    assert.deepEqual([geri.sinif, ...satirlari(geri)], ["hemen", "Şube görünümü: Bütün şubeler → Tuzla"]);
  });

  test("söylenmeyen, başka şubeyi ya da yalnız rakamını isteyen söz sorulur; asistan kendiliğinden görünüm değiştiremez", async () => {
    for (const [sube, soz, neden] of [
      ["Marina", "Marina'nın cirosunu göster", "istek"],
      ["Marina", "Tuzla'yı göster", "ad"],
      ["Marina", "bugün kaç latte sattık", "ad"],
      ["Tümü", "hepsini göster", "ad"],
    ] as const) {
      const k = await ac(arac, { sube }, { soz });
      assert.deepEqual([k.sinif, k.neden], ["birKez", neden], soz);
      const out = await onayla(k, { istek: { niyet: "kendiliginden", kanal: "ekran" } });
      assert.notEqual(out.status, "done");
      assert.equal(secili(), "tuzla", soz);
    }
    assert.equal((await ac(arac, { sube: "Marina" })).sinif, "birKez", "konuşma yoksa sorulur");
  });

  test("belirsiz ad ya da söylenmeyen şube: aday listesi; seçilen şube artık belirsiz değil", async () => {
    await x.t.db.insert(s.branches).values({ id: "marinayat", name: "Marina Yat", kind: "fiziksel", posSource: "asilpos", active: true, sortOrder: 11 });
    try {
      assert.deepEqual((await acilmaz(arac, { sube: "mari" })).secenek, ["Marina", "Marina Yat"]);
      const bos = (await acilmaz(arac, {})).secenek ?? [];
      assert.ok(bos.includes("Nairobi") && bos.at(-1) === "Bütün şubeler", String(bos));
      assert.ok(!bos.includes("Eski Şube") && !bos.includes("Tuzla"), "pasif şube ve şimdiki görünüm aday değil");
      const yat = await ac(arac, { sube: "Marina" }, { soz: "Marina Yat'ı göster" });
      assert.deepEqual([yat.sinif, yat.neden], ["birKez", "ad"], "modelin yanlış seçtiği kısa ad sorulur");
      assert.equal((await ac(arac, { sube: "Marina Yat" }, { soz: "Marina Yat'ı göster" })).sinif, "hemen");
    } finally {
      await x.t.db.delete(s.branches).where(eq(s.branches.id, "marinayat"));
    }
  });

  test("olmayan ya da pasif şubeye, zaten seçili görünüme ve tek şubeli işletmede kart açılmaz", async () => {
    assert.match((await acilmaz(arac, { sube: "Kadıköy" })).message, /^Şube bulunamadı: “Kadıköy”/);
    assert.match((await acilmaz(arac, { sube: "Eski Şube" })).message, /^Şube bulunamadı/);
    assert.match((await acilmaz(arac, { sube: "Tuzla" })).message, /zaten Tuzla.*kart açılmadı/);
    sec(ALL_BRANCHES);
    assert.match((await acilmaz(arac, { sube: "hepsi" }, { kapsam: ALL_BRANCHES })).message, /zaten Bütün şubeler/);
    sec("tuzla");
    for (const id of ["marina", "nairobi", "online"]) await etkin(id, false);
    try {
      assert.match((await acilmaz(arac, { sube: "Tümü" })).message, /tek şube/i);
    } finally {
      for (const id of ["marina", "nairobi", "online"]) await etkin(id, true);
    }
  });

  test("başka para birimli şube de seçicideki gibi gösterilir", async () => {
    const k = await ac(arac, { sube: "Nairobi" }, { soz: "Nairobi'yi göster" });
    assert.equal(k.sinif, "hemen");
    assert.equal((await onayla(k)).status, "done");
    assert.equal(secili(), "nairobi");
    const geri = await ac(arac, { sube: "Tuzla" }, { kapsam: "nairobi", soz: "Tuzla'ya dön" });
    assert.deepEqual([geri.sinif, (await onayla(geri)).status, secili()], ["hemen", "done", "tuzla"]);
  });

  test("yetki: müdür ve personel kart açamaz; şubelerle sınırlı yönetici başka şubeye geçemez", async () => {
    for (const kim of [x.mert, x.ayse]) await assert.rejects(ac(arac, { sube: "Marina" }, { kim, soz: "Marina'yı göster" }), () => true, kim.role);
    const k = await ac(arac, { sube: "Nairobi" }, { soz: "Nairobi'yi göster" });
    for (const kim of [x.mert, x.ayse, { ...x.ali, subeKapsami: ["tuzla", "marina"], anaIsletme: false }]) {
      x.t.me = kim;
      assert.notEqual((await onayla(k)).status, "done", kim.role);
      assert.equal(secili(), "tuzla", kim.role);
    }
  });

  test("kart açıkken görünüm başka şubeye geçtiyse değişmez; istenen şubeye geçtiyse kart yine tutar", async () => {
    const k = await ac(arac, { sube: "Marina" }, { soz: "Marina'yı göster" });
    sec("nairobi");
    const out = await onayla(k);
    assert.equal(out.status, "failed");
    assert.match(out.message, /görünümü bu arada değişti/);
    assert.equal(secili(), "nairobi");

    sec("tuzla");
    const k2 = await ac(arac, { sube: "Marina" }, { soz: "Marina'yı göster" });
    sec("marina");
    assert.equal((await onayla(k2)).status, "done");
    // Pasife alınan şubeye geçilmez: seçim sessizce "Tümü"ye düşmez
    sec("tuzla");
    const k3 = await ac(arac, { sube: "Nairobi" }, { soz: "Nairobi'yi göster" });
    await etkin("nairobi", false);
    try {
      assert.notEqual((await onayla(k3)).status, "done");
      assert.equal(secili(), "tuzla");
    } finally {
      await etkin("nairobi", true);
    }
  });

  test("Geri al: kişi sonradan başka şubeye geçtiyse dokunmaz", async () => {
    const k = await ac(arac, { sube: "Marina" }, { soz: "Marina'yı göster" });
    await onayla(k);
    sec("nairobi");
    const g = await geriAl(k);
    assert.notEqual(g.status, "undone");
    assert.match(g.message, /görünümü bu arada değişti/);
    assert.equal(secili(), "nairobi");
  });

  test("sesle ve çok adımlı planda yapılmaz: kart ve plan satırı açılmaz", async () => {
    const { planOp, planSteps } = await import("../src/server/assistant-ops/plan");
    const turns = [{ role: "user" as const, text: "Marina'yı göster" }];
    await assert.rejects(planOp(x.t.me as never, arac, { sube: "Marina" }, { scope: "tuzla", kanal: "ses", temiz: true, turns }), (e: Error) => e instanceof KartReddi && e.message === red.sesGorunum);
    await assert.rejects(planOp(x.t.me as never, arac, { sube: "Marina" }, { scope: "tuzla", kanal: "ses", dil: "en", turns }), { message: onizlemeMetin.en.red.sesGorunum });
    const adimlar = [{ islem: arac, girdi: JSON.stringify({ sube: "Marina" }) }, { islem: "hatirlatici_ekle", girdi: JSON.stringify({ baslik: "Çay al", tur: "diger", ilkTarih: "2026-12-21", tekrar: "none" }) }];
    await assert.rejects(planSteps(x.t.me as never, { adimlar }, { scope: "tuzla" }), /Girdi geçersiz/);
    assert.deepEqual([await planlar(), secili()], [0, "tuzla"]);
  });

  test("İngilizce kart ve soru", async () => {
    const k = await ac(arac, { sube: "Marina" }, { soz: "show marina", dil: "en" });
    assert.deepEqual([k.sinif, k.title, ...satirlari(k)], ["hemen", "The panel will show Marina", "Branch view: Tuzla → Marina"]);
    assert.equal((await onayla(k, { dil: "en" })).message, "The panel is now showing Marina.");
    sec("tuzla");
    assert.equal((await acilmaz(arac, {}, { dil: "en" })).secenek?.at(-1), "All branches");
  });
});
