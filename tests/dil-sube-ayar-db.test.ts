// Şubeler ve bir şubenin ayarları gerçek Postgres'te, sayfanın kendisi çizilerek (docs/DIL.md): Türkçesi ekran çevrilmeden
// önceki çıktıyla aynı (tests/fixtures/para-altin/dil-sube-ayar), İngilizcede Türkçe kalmaz; tam, asıl ve şubelerle sınırlı
// yönetici, Türkiye'deki kafe ve yurt dışındaki mağaza. Eylemler: yazılan satır, işlem geçmişi ve hangi işin geçtiği eylemi
// yapanın diline bağlı değil.
//
// DIL_SUBE_AYAR_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/dil-sube-ayar-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import { createElement } from "react";

import { ALL_BRANCHES } from "../src/lib/branches";
import type { Dil } from "../src/lib/dil";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { terimMetni } from "../src/lib/terimler";
import * as s from "../src/server/db/schema";

import { kafeSozleri, okunanSozler } from "./helpers/kafe-sozu";
import { sade, turkceIz } from "./helpers/kullanici-cizimleri";
import { altin } from "./helpers/para-altin";
import { girisYap, KENYA, kur, type Ortam } from "./helpers/para-altin-db";
import { balonlariAc, ciz, istemciKancalari } from "./helpers/sunucu-cizimi";

const URL_ = process.env.DIL_SUBE_AYAR_TEST_DATABASE_URL;

/** İngilizce sayfadaki Türkçe kartlar (`<div lang="tr">`, docs/DIL.md › Kapsam) ve sayfanın geri kalanı */
function turkceKartlar(html: string): { kartlar: string[]; kalan: string } {
  const kartlar: string[] = [];
  let kalan = html;
  for (let i = kalan.indexOf('<div lang="tr">'); i >= 0; i = kalan.indexOf('<div lang="tr">')) {
    const etiket = /<(\/?)div\b[^>]*>/g;
    etiket.lastIndex = i;
    let derinlik = 0;
    let son = kalan.length;
    for (let e = etiket.exec(kalan); e; e = etiket.exec(kalan)) {
      derinlik += e[1] ? -1 : 1;
      if (!derinlik) {
        son = etiket.lastIndex;
        break;
      }
    }
    kartlar.push(kalan.slice(i, son));
    kalan = kalan.slice(0, i) + kalan.slice(son);
  }
  return { kartlar, kalan };
}
/** Test balonları iki dilde açar (balonlariAc): Türkçesi ve kayıtların adları (veri) aranan metinden çıkar */
const kalanlar = (html: string) => {
  const balon = (["geçiş dönemi", "geçiş raporu", "engel"] as const).map((ad) => terimMetni(ad, "tr")!).map((t) => `${t.ad}: ${t.aciklama}`);
  const soz = [...balon, "Kapalı Şube", "kasa@ornek.com"].reduce((m, x) => m.replaceAll(x, " "), okunanSozler(html));
  return turkceKalanlar(soz, TURKCE_ASCII).map((t) => `"${t}" … ${soz.slice(Math.max(0, soz.indexOf(t) - 50), soz.indexOf(t) + 50)}`);
};
/** Kartların açtığı yer imleri, görünme sırasıyla */
const kartKimlikleri = (html: string) => [...html.matchAll(/ id="([a-z][a-z-]*)"/g)].map((m) => m[1]);

describe("Şubeler ve şube ayarları okuyanın dilinde", { skip: !URL_ && "DIL_SUBE_AYAR_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  let tutucuyla: typeof import("../src/server/auth/istek-tutucusu").tutucuyla;
  const kisi: Record<"tam" | "sinirli" | "ikiSubeli" | "asil", number> = { tam: 0, sinirli: 0, ikiSubeli: 0, asil: 0 };

  before(async () => {
    istemciKancalari("/panel/subeler");
    balonlariAc();
    ({ tutucuyla } = await import("../src/server/auth/istek-tutucusu"));
    o = await kur(URL_!, `lm_dil_sube_ayar_${process.pid}`, "verili");
    process.env.LADMIN_ANA_ADMIN = "asil@ornek.com";
    await o.db.update(s.branches).set({ sector: "ev_yasam", features: ["barkod", "varyant", "stok", "malkabul", "sayim", "mobilpara"], openedOn: "2026-11-02" }).where(eq(s.branches.id, KENYA.id));
    const ekle = async (deger: Partial<typeof s.users.$inferInsert> & { name: string }) =>
      (await o.db.insert(s.users).values({ email: `${deger.name.toLowerCase().replace(/\W+/g, "-")}@ornek.com`, role: "admin", passwordHash: "x", ...deger } as typeof s.users.$inferInsert).returning({ id: s.users.id }))[0].id;
    kisi.asil = await ekle({ name: "Asil" });
    kisi.tam = await ekle({ name: "Alex Full" });
    kisi.sinirli = await ekle({ name: "Sam Limited", branchScoped: true });
    kisi.ikiSubeli = await ekle({ name: "Toni Limited", branchScoped: true });
    await o.db.insert(s.userBranchScopes).values([
      { userId: kisi.sinirli, branchId: KENYA.id },
      { userId: kisi.ikiSubeli, branchId: "marina" },
      { userId: kisi.ikiSubeli, branchId: KENYA.id },
    ]);
  });
  after(async () => {
    await o?.kapat();
  });

  /** Kişi `kim`, dili `dil` (Türkçe: dil seçmemiş); `id` verilirse o şubenin ayarları, yoksa Şubeler listesi */
  async function sayfa(kim: number, dil: Dil, secili: string, id?: string): Promise<string> {
    await o.db.update(s.users).set({ locale: dil === "en" ? "en" : null }).where(eq(s.users.id, kim));
    await girisYap(o, kim, secili);
    istemciKancalari(id ? `/panel/subeler/${id}` : "/panel/subeler");
    const mod = (id ? await import("../src/app/panel/subeler/[id]/page") : await import("../src/app/panel/subeler/page")) as { default: unknown };
    return tutucuyla(() => ciz(createElement(mod.default as never, { params: Promise.resolve({ id }), searchParams: Promise.resolve({}) } as never)));
  }
  const DURUMLAR: readonly (readonly [ad: string, kim: keyof typeof kisi, secili: string, id?: string])[] = [
    ["liste, tam yönetici", "tam", ALL_BRANCHES],
    ["liste, asıl yönetici", "asil", ALL_BRANCHES],
    ["liste, mağazayla sınırlı", "sinirli", KENYA.id],
    ["liste, iki şubeyle sınırlı", "ikiSubeli", "marina"],
    ["Tuzla, tam yönetici", "tam", ALL_BRANCHES, "tuzla"],
    ["Marina, tam yönetici", "tam", "tuzla", "marina"],
    ["Marina, iki şubeyle sınırlı", "ikiSubeli", "marina", "marina"],
    ["mağaza, tam yönetici", "tam", ALL_BRANCHES, KENYA.id],
    ["mağaza, asıl yönetici", "asil", KENYA.id, KENYA.id],
    ["mağaza, mağazayla sınırlı", "sinirli", KENYA.id, KENYA.id],
    ["kapalı şube", "tam", ALL_BRANCHES, "kapali"],
    ["online kanal", "tam", ALL_BRANCHES, "online"],
  ];

  test("sayfaların Türkçesi ekran çevrilmeden önceki gibi", async () => {
    const izler: Record<string, unknown> = {};
    for (const [ad, kim, secili, id] of DURUMLAR) izler[ad] = turkceIz(sade(await sayfa(kisi[kim], "tr", secili, id)));
    altin("dil-sube-ayar/sayfalar", izler);
  });

  // ---------------------------------------------------------------- Eylemler

  /**
   * Bir yöneticinin bu ekranlardan yapabildiği her kayıt ve her ret; sonra her satır eski hâline döner. Yazılanlar: şubelerin
   * satırları, ayarları ve işlem geçmişi
   */
  async function senaryo(kim: keyof typeof kisi, dil: Dil) {
    const a = await import("../src/server/actions/branch-settings");
    const { saveBranchHours } = await import("../src/server/actions/branch-hours");
    const { setMenuKaynagi } = await import("../src/server/actions/menu-kaynagi");
    const { updateBranch } = await import("../src/server/actions/branches");
    const oku = async () => ({
      subeler: (await o.db.select().from(s.branches).orderBy(s.branches.id)).map(({ updatedAt: _u, profileChangedAt, ...b }) => ({ ...b, damga: profileChangedAt !== null })),
      ayarlar: (await o.db.select().from(s.branchSettings).orderBy(s.branchSettings.branchId, s.branchSettings.grp)).map(({ updatedAt: _u, ...x }) => x),
    });
    const [subelerOnce, ayarlarOnce, durumOnce] = [await o.db.select().from(s.branches), await o.db.select().from(s.branchSettings), await o.db.select().from(s.integrationState)];
    const gecmisSonu = Math.max(0, ...(await o.db.select({ id: s.activityLog.id }).from(s.activityLog)).map((x) => x.id));
    await o.db.update(s.users).set({ locale: dil === "en" ? "en" : null }).where(eq(s.users.id, kisi[kim]));
    await girisYap(o, kisi[kim], kim === "tam" ? ALL_BRANCHES : KENYA.id);
    const yanitlar: [string, unknown][] = [];
    const yap = async (ad: string, fn: () => Promise<unknown>) => {
      const r = await tutucuyla(fn).catch((e: Error & { to?: string }) => {
        if (e.message !== "NEXT_REDIRECT") throw e;
        return { ok: false as const, error: `→ ${e.to}` };
      });
      yanitlar.push([ad, r]);
    };
    const m = KENYA.id;
    const K = "marina";
    const bosKimlik = { isletme: null, adres: null, telefon: null, fisUst: null, fisAlt: null };

    // Kayıtlar
    await yap("özellik aç", () => a.setBranchFeature({ branchId: m, feature: "iade", on: true }));
    await yap("özellik zaten açık", () => a.setBranchFeature({ branchId: m, feature: "iade", on: true }));
    await yap("özellik kapat", () => a.setBranchFeature({ branchId: m, feature: "stok", on: false }));
    await yap("takvim", () => a.saveBranchCalendar({ branchId: m, openDays: 30, eveningHour: 21 }));
    await yap("takvim, değişmeden", () => a.saveBranchCalendar({ branchId: m, openDays: 30, eveningHour: 21 }));
    await yap("cihaz", () => a.saveTillDevice({ branchId: m, device: "diger", registerNo: " AB1 ", bank: "Example" }));
    await yap("cihaz sil", () => a.saveTillDevice({ branchId: m, device: null, registerNo: null, bank: null }));
    await yap("fiş", () => a.saveBranchIdentity({ branchId: m, ...bosKimlik, isletme: "Example Store", fisAlt: "Thanks" }));
    await yap("fiş, değişmeden", () => a.saveBranchIdentity({ branchId: m, ...bosKimlik, isletme: "Example Store", fisAlt: "Thanks" }));
    await yap("kör sayım aç", () => a.saveBlindCount({ branchId: m, enabled: true }));
    await yap("kör sayım kapat", () => a.saveBlindCount({ branchId: m, enabled: false }));
    await yap("özet tabanı", () => a.saveOzetTabani({ branchId: m, madde: 1500, stok: null }));
    await yap("özet tabanı, değişmeden", () => a.saveOzetTabani({ branchId: m, madde: 1500 }));
    await yap("stok kipi", () => a.saveStockLedgerKip({ branchId: m, kip: "faturali" }));
    await yap("stok kipi varsayılan", () => a.saveStockLedgerKip({ branchId: m, kip: null }));
    await yap("hazır vardiya", () => a.saveShiftPresets({ branchId: m, morning: { start: "08:00", end: "16:00" }, evening: null }));
    await yap("hazır vardiya, değişmeden", () => a.saveShiftPresets({ branchId: m, morning: { start: "08:00", end: "16:00" }, evening: null }));
    await yap("hazır vardiya kaldır", () => a.saveShiftPresets({ branchId: m, morning: null, evening: null }));
    await yap("şube düzenle", () => updateBranch({ id: m, name: "Nairobi West", openedOn: "2026-10-01", posRate: 0.0275, email: "west@ornek.com" }));
    await yap("şube düzenle, değişmeden", () => updateBranch({ id: m, name: "Nairobi West", openedOn: "2026-10-01" }));
    await yap("menü panelden", () => setMenuKaynagi({ branchId: m, kaynak: "panel" }));
    if (kim === "tam") {
      await yap("kafe, özellik kapat", () => a.setBranchFeature({ branchId: "tuzla", feature: "garson", on: false }));
      await yap("kafe, cihaz", () => a.saveTillDevice({ branchId: "tuzla", device: "pavo", registerNo: "AB1", bank: null }));
      await yap("kafe, takvimi ayır", () => a.setBranchSettingLink({ branchId: K, group: "isletme.takvim", sameAs: null }));
      await yap("kafe, takvimi aynı yap", () => a.setBranchSettingLink({ branchId: K, group: "isletme.takvim", sameAs: "tuzla" }));
      await yap("kafe, geçiş dönemi", () => setMenuKaynagi({ branchId: K, kaynak: "karma" }));
      await yap("kafe, faturayla stok kapat", () => a.saveInvoiceToStock({ branchId: "tuzla", on: false, from: "2026-12-10" }));
    }

    // Retler
    await yap("ret: karaoke başka şubede", () => a.setBranchFeature({ branchId: K, feature: "karaoke", on: true }));
    await yap("ret: tipte olmayan özellik", () => a.setBranchFeature({ branchId: m, feature: "karaoke", on: true }));
    await yap("ret: kilitli özellik", () => a.setBranchFeature({ branchId: m, feature: "site", on: true }));
    await yap("ret: online kanalın özelliği", () => a.setBranchFeature({ branchId: "online", feature: "karaoke", on: true }));
    await yap("ret: olmayan şubenin özelliği", () => a.setBranchFeature({ branchId: "yok", feature: "karaoke", on: true }));
    await yap("ret: gün yok", () => a.saveBranchCalendar({ branchId: m, openDays: Number.NaN, eveningHour: 20 }));
    await yap("ret: gün kesirli", () => a.saveBranchCalendar({ branchId: m, openDays: 2.5, eveningHour: 20 }));
    await yap("ret: gün az", () => a.saveBranchCalendar({ branchId: m, openDays: 0, eveningHour: 20 }));
    await yap("ret: gün çok", () => a.saveBranchCalendar({ branchId: m, openDays: 40, eveningHour: 20 }));
    await yap("ret: saat yok", () => a.saveBranchCalendar({ branchId: m, openDays: 30, eveningHour: Number.NaN }));
    await yap("ret: saat erken", () => a.saveBranchCalendar({ branchId: m, openDays: 30, eveningHour: 5 }));
    await yap("ret: saat geç", () => a.saveBranchCalendar({ branchId: m, openDays: 30, eveningHour: 24 }));
    await yap("ret: Türkiye'nin cihazı", () => a.saveTillDevice({ branchId: m, device: "tokenkablo", registerNo: null, bank: null }));
    await yap("ret: sicil uzun", () => a.saveTillDevice({ branchId: m, device: null, registerNo: "1".repeat(41), bank: null }));
    await yap("ret: banka uzun", () => a.saveTillDevice({ branchId: m, device: null, registerNo: null, bank: "b".repeat(61) }));
    for (const alan of ["isletme", "adres", "telefon", "fisUst", "fisAlt"] as const) await yap(`ret: ${alan} uzun`, () => a.saveBranchIdentity({ branchId: m, ...bosKimlik, [alan]: "x".repeat(2000) }));
    for (const alan of ["madde", "stok"] as const)
      for (const [ad, v] of [["yok", Number.NaN], ["kesirli", 1.5], ["az", 0], ["çok", 1e12]] as const) await yap(`ret: ${alan} tabanı ${ad}`, () => a.saveOzetTabani({ branchId: m, madde: null, [alan]: v }));
    await yap("ret: taban Türk lirası şubesinde", () => a.saveOzetTabani({ branchId: "tuzla", madde: 100 }));
    await yap("ret: olmayan şubenin tabanı", () => a.saveOzetTabani({ branchId: "yok", madde: 100 }));
    await yap("ret: olmayan şubenin stok kipi", () => a.saveStockLedgerKip({ branchId: "yok", kip: null }));
    await yap("ret: fatura gelmeyen şube", () => a.saveInvoiceToStock({ branchId: m, on: false }));
    await yap("ret: geçmiş gün", () => a.saveInvoiceToStock({ branchId: "tuzla", on: false, from: "2026-11-01" }));
    await yap("ret: çok ileri gün", () => a.saveInvoiceToStock({ branchId: "tuzla", on: false, from: "2028-11-01" }));
    await yap("ret: zaten açık", () => a.saveInvoiceToStock({ branchId: "marina", on: true, from: "2026-11-25" }));
    await yap("ret: vardiya saati yok", () => a.saveShiftPresets({ branchId: m, morning: { start: "", end: "16:00" }, evening: null }));
    await yap("ret: vardiya uzun", () => a.saveShiftPresets({ branchId: m, morning: null, evening: { start: "06:00", end: "05:00" } }));
    await yap("ret: iki vardiya aynı", () => a.saveShiftPresets({ branchId: m, morning: { start: "08:00", end: "16:00" }, evening: { start: "08:00", end: "16:00" } }));
    await yap("ret: olmayan grup", () => a.setBranchSettingLink({ branchId: m, group: "yok", sameAs: null }));
    await yap("ret: bağsız grup", () => a.setBranchSettingLink({ branchId: m, group: "kasa.cihaz", sameAs: "tuzla" }));
    await yap("ret: kendisiyle aynı", () => a.setBranchSettingLink({ branchId: m, group: "isletme.takvim", sameAs: m }));
    await yap("ret: zaten kendi ayarı", () => a.setBranchSettingLink({ branchId: m, group: "isletme.takvim", sameAs: null }));
    await yap("ret: ana ayar", () => a.setBranchSettingLink({ branchId: "tuzla", group: "isletme.takvim", sameAs: K }));
    await yap("ret: bağlıyken kaydet", () => a.saveBranchCalendar({ branchId: K, openDays: 20, eveningHour: 20 }));
    await yap("ret: kapalı şubeyle aynı", () => a.setBranchSettingLink({ branchId: m, group: "isletme.takvim", sameAs: "kapali" }));
    await yap("ret: anahtar", () => a.saveAsilposSecret({ branchId: m, secret: null }));
    await yap("ret: sitesiz şubenin saati", () => saveBranchHours({ branchId: m, weeklyHours: null }));
    await yap("ret: olmayan şubenin saati", () => saveBranchHours({ branchId: "yok", weeklyHours: null }));
    await yap("ret: sitesiz şubede geçiş dönemi", () => setMenuKaynagi({ branchId: m, kaynak: "karma" }));
    await yap("ret: raporsuz panel", () => setMenuKaynagi({ branchId: K, kaynak: "panel" }));
    await yap("ret: online kanalın menüsü", () => setMenuKaynagi({ branchId: "online", kaynak: "site" }));
    await yap("ret: ad boş", () => updateBranch({ id: m, name: " " }));
    await yap("ret: ad uzun", () => updateBranch({ id: m, name: "n".repeat(200) }));
    await yap("ret: ad var", () => updateBranch({ id: m, name: "marina" }));
    await yap("ret: tarih", () => updateBranch({ id: m, openedOn: "2026-13-40" }));
    await yap("ret: oran eksi", () => updateBranch({ id: m, posRate: -1 }));
    await yap("ret: oran çok", () => updateBranch({ id: m, posRate: 0.9 }));
    await yap("ret: e-posta", () => updateBranch({ id: m, email: "yok" }));
    await yap("ret: e-posta başkasının", () => updateBranch({ id: m, email: "asil@ornek.com" }));
    await yap("ret: olmayan şube", () => updateBranch({ id: "yok", name: "X" }));
    await yap("ret: şubeyi kapat", () => updateBranch({ id: m, active: false }));
    await yap("ret: kasa programı", () => updateBranch({ id: m, posSource: "yok" }));

    const gecmis = (await o.db.select().from(s.activityLog).orderBy(s.activityLog.id)).filter((x) => x.id > gecmisSonu).map((x) => ({ action: x.action, detail: x.detail, branchId: x.branchId }));
    const yazilan = { ...(await oku()), gecmis };
    // Sonraki senaryo aynı yerden başlar
    await o.db.delete(s.branchSettings);
    if (ayarlarOnce.length) await o.db.insert(s.branchSettings).values(ayarlarOnce);
    await o.db.delete(s.integrationState);
    if (durumOnce.length) await o.db.insert(s.integrationState).values(durumOnce);
    for (const { id, ...b } of subelerOnce) await o.db.update(s.branches).set(b).where(eq(s.branches.id, id));
    await o.db.update(s.users).set({ locale: null }).where(eq(s.users.id, kisi[kim]));
    return { yanitlar, yazilan };
  }

  test("eylemlerin Türkçe iletileri, yazılan satırlar ve işlem geçmişi çeviriden önceki gibi", async () => {
    altin("dil-sube-ayar/eylemler", { tam: await senaryo("tam", "tr"), sinirli: await senaryo("sinirli", "tr") });
  });

  test("İngilizce sayfada Türkçe yalnız henüz çevrilmemiş kartlarda; kartların kendisi ve alanları iki dilde aynı", async () => {
    const kalan: string[] = [];
    for (const [ad, kim, secili, id] of DURUMLAR) {
      const [tr, en] = [await sayfa(kisi[kim], "tr", secili, id), await sayfa(kisi[kim], "en", secili, id)];
      const { kartlar, kalan: govde } = turkceKartlar(en);
      for (const k of kalanlar(govde)) kalan.push(`${ad}: ${k}`);
      if (!id) assert.equal(kartlar.length, 0, `${ad}: listede çevrilmemiş kart yok`);
      assert.deepEqual(kartKimlikleri(en), kartKimlikleri(tr), ad);
      assert.doesNotMatch(tr, /lang="/, `${ad}: Türkçe sayfada dil işareti yok`);
      if (id === KENYA.id || kim === "sinirli") assert.deepEqual(kafeSozleri(govde.replace(/ href="[^"]*"/g, "")), [], ad);
    }
    assert.deepEqual(kalan, []);
  });

  test("eylemi İngilizce kullanan aynı satırları ve aynı işlem geçmişini yazar; iletiler İngilizce", async () => {
    for (const kim of ["tam", "sinirli"] as const) {
      const [tr, en] = [await senaryo(kim, "tr"), await senaryo(kim, "en")];
      assert.deepEqual(en.yazilan, tr.yazilan, kim);
      assert.deepEqual(en.yanitlar.map(([ad, y]) => [ad, (y as { ok?: boolean }).ok]), tr.yanitlar.map(([ad, y]) => [ad, (y as { ok?: boolean }).ok]), kim);
      const kalan = en.yanitlar.flatMap(([ad, y]) => {
        const r = y as { ok?: boolean; error?: string };
        return r.ok === false && !r.error!.startsWith("→") ? turkceKalanlar(r.error!, TURKCE_ASCII).map((t) => `${kim}, ${ad}: "${t}" (${r.error})`) : [];
      });
      assert.deepEqual(kalan, []);
    }
  });
});
