// Asistanın ve Claude bağlantısının okuma araçları yabancı para birimli şubede (PN08; docs/PARA-BICIMI.md › PN08), gerçek
// Postgres'te. Para altınının "verili" kurulumu (tests/helpers/para-altin-db.ts: Nairobi KES perakende, işaretli 777.777 KES
// verisi: ay bilgisi, iki kasa raporu, AsilPOS günü ve ürün satışı, aylık harcama, zayi). Hazır ekranların araçları Nairobi
// seçiliyken ve adıyla sorulduğunda açık:
// (a) Claude bağlantısı: ay_ozeti (ay ve yıl; sesli kanalın dar biçimi) Genel bakış ve Gelir-gider'in rakamlarıyla, KDV hariç
//     ciro ülkenin oranıyla; kasa_raporlari'nın hesap satırları şilinle. "Tümü"de Nairobi'nin adı ve tutarı yok.
// (b) Panel asistanı: gunluk_satislar ve asilpos_durumu Nairobi'nin kasasından, kaynak metni para birimini kodla söyler;
//     Tuzla'da kaynak metni bugünkü gibi. Ürüne bağlanmamış satırda adlar listelenmez, satır "bağlı değil" sayılmaz:
//     Ayarlar › AsilPOS kartının tek satırı (Marina'da adlar bugünkü gibi).
// (c) Sesli asistan: gelir_gider (mal maliyeti yok), kacak_kayip (yalnız miktar; bağlantı kafede açık Kayıp önleme, mağazada Kaçak raporu ekranına),
//     zayi, hatirlaticilar (işletme geneli hatırlatıcı yok, şubenin kendi hatırlatıcısı var; Ödemeler kapalı, bağlantı yok).
// Her çıktıda Türk lirası izi yok (P12'nin taramasıyla aynı desen).
//
// ASISTAN_YABANCI_PARA_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/asistan-yabanci-para-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { and, eq } from "drizzle-orm";

import { ALL_BRANCHES } from "../src/lib/branches";
import { ekranParadaAcik } from "../src/lib/ekran-para";
import { kurus } from "../src/lib/money";
import { ULKELER, type Ulke } from "../src/lib/sube-tipi";
import * as s from "../src/server/db/schema";

import { BUGUN, girisYap, KENYA, KENYA_IZ, KENYA_TUTAR, kur, SIMDI, type Ortam } from "./helpers/para-altin-db";

const URL_ = process.env.ASISTAN_YABANCI_PARA_TEST_DATABASE_URL;
/** Türk lirası izi: sembol, kısaltma, adı ya da kodu (tests/para-sizinti-gun-db.test.ts ile aynı) */
const TL_IZI = /₺|\bTL\b|\b[Ll]ira\b|\bTRY\b/;
/** Nairobi'nin ayının KDV hariç cirosu: ay bilgisiyle yazılan ciro tek seferde Kenya'nın oranıyla (%16) */
const NET = kurus(KENYA_TUTAR / 1.16);

function izsiz(v: unknown, ne: string): void {
  const t = JSON.stringify(v);
  const m = TL_IZI.exec(t);
  assert.equal(m, null, `${ne}: Türk lirası izi: …${m ? t.slice(Math.max(0, m.index - 80), m.index + 30) : ""}…`);
}

describe("okuma araçları yabancı para birimli şubede (PN08)", { skip: !URL_ && "ASISTAN_YABANCI_PARA_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;

  before(async () => {
    o = await kur(URL_!, `laffogato_asistan_yabanci_${process.pid}`, "verili");
  });
  after(async () => {
    await o?.kapat();
  });

  async function kapsamda<T>(k: string, fn: () => Promise<T>): Promise<T> {
    await girisYap(o, o.users.admin, k);
    const { withBranchScope } = await import("../src/server/branch-scope");
    return withBranchScope(k, fn);
  }

  async function mcp(name: string, args: Record<string, unknown>, ses = false): Promise<Record<string, unknown>> {
    const { TOOLS } = await import("../src/server/mcp/tools");
    const t = TOOLS.find((x) => x.name === name)!;
    return (t.run as (a: unknown, c: unknown) => Promise<Record<string, unknown>>)(t.inputSchema.parse(args), { base: "https://panel.test", now: SIMDI, ...(ses ? { sesKanali: true } : {}) });
  }

  async function asistan(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const { ASSISTANT_TOOLS } = await import("../src/server/ai/assistant/tools");
    const t = ASSISTANT_TOOLS.find((x) => x.name === name)!;
    return (await (t.run as (a: unknown, c: unknown) => Promise<unknown>)(t.inputSchema.parse(args), { base: "", now: SIMDI })) as Record<string, unknown>;
  }

  // ---------------------------------------------------------------- (a) Claude bağlantısı

  test("(a) ay_ozeti: Nairobi seçiliyken ve adıyla Genel bakış'ın rakamları şilinle; KDV hariç ciro Kenya'nın oranıyla; Türk lirası izi yok", async () => {
    for (const [ne, r] of [
      ["seçili", await kapsamda("nairobi", () => mcp("ay_ozeti", { ay: o.ay }))],
      ["adıyla", await kapsamda(ALL_BRANCHES, () => mcp("ay_ozeti", { ay: o.ay, sube: "Nairobi" }))],
    ] as const) {
      assert.equal(r.kapali, undefined, `${ne}: ${JSON.stringify(r).slice(0, 300)}`);
      assert.equal(r.kapsam, "Nairobi");
      assert.equal(r.paraBirimi, "KES");
      assert.equal(r.kdvOrani, 0.16, "ülkenin oranı cevapta");
      const g = r.gerceklesen as { ciroKdvDahil: number; ciroKdvHaric: number; kdv: number; aylikHarcamalar: number; toplamGider: number; kar: number };
      assert.equal(g.ciroKdvDahil, KENYA_TUTAR);
      assert.equal(g.ciroKdvHaric, NET);
      assert.equal(kurus(g.ciroKdvHaric + g.kdv), KENYA_TUTAR);
      assert.equal(g.aylikHarcamalar, KENYA_TUTAR, "Nairobi'nin aylık harcaması");
      assert.equal(g.kar, kurus(NET - g.toplamGider));
      const hesap = (r.hesap as string[]).join("\n");
      assert.match(hesap, /777\.777 KES ÷ 1,16 \(ayın cirosu tek seferde, ülkenin standart oranı %16\)/, hesap);
      assert.match(String((r.not as { metin: string }).metin), /^Tutarlar Kenya şilini ile\./);
      for (const alan of ["teorik", "tahmin", "basaBas"]) assert.ok(!(alan in r), `${ne}: ${alan}`);
      izsiz(r, `ay_ozeti ${ne}`);
    }
    const yil = await kapsamda("nairobi", () => mcp("ay_ozeti", { yil: 2026 }));
    assert.equal(yil.kapali, undefined);
    assert.deepEqual(
      (yil.aylar as { ay: string; ciroKdvHaric: number }[]).find((a) => a.ay === o.ay),
      { ay: o.ay, ayAdi: "Kasım 2026", ciroKdvDahil: KENYA_TUTAR, ciroKdvHaric: NET, gider: (yil.aylar as { ay: string; gider: number }[]).find((a) => a.ay === o.ay)!.gider, kar: (yil.aylar as { ay: string; kar: number }[]).find((a) => a.ay === o.ay)!.kar },
    );
    izsiz(yil, "ay_ozeti yıl");
    // Sesli kanal: dar biçim, mal maliyeti yok
    const ses = await kapsamda("nairobi", () => mcp("ay_ozeti", { ay: o.ay }, true));
    assert.equal(ses.malMaliyeti, null);
    assert.equal(ses.ciroKdvHaric, NET);
    assert.ok(!("aySonuTahminiKar" in ses));
    izsiz(ses, "ay_ozeti ses");
  });

  test("(a) kasa_raporlari: Nairobi'nin iki raporu, hesap satırları şilinle; Tümü'de Nairobi'nin adı ve tutarı yok", async () => {
    const r = await kapsamda("nairobi", () => mcp("kasa_raporlari", { baslangic: `${o.ay}-01`, bitis: BUGUN }));
    assert.equal(r.kapali, undefined, JSON.stringify(r).slice(0, 300));
    assert.equal((r.toplam as { zToplam: number }).zToplam, 2 * KENYA_TUTAR);
    const hesap = r.hesap as string[];
    assert.match(hesap[0], /1 KES'ten küçük fark tutuyor sayılır$/);
    assert.match(hesap[1], /Z toplamı 1\.555\.554 KES \(nakit 1\.555\.554 KES/);
    izsiz(r, "kasa_raporlari");
    for (const [name, args] of [
      ["ay_ozeti", { ay: o.ay }],
      ["kasa_raporlari", { baslangic: `${o.ay}-01`, bitis: BUGUN }],
    ] as const) {
      const tumu = JSON.stringify(await kapsamda(ALL_BRANCHES, () => mcp(name, args)));
      assert.doesNotMatch(tumu, KENYA_IZ, `${name}: Tümü'de Nairobi'nin tutarı`);
      assert.doesNotMatch(tumu, /Nairobi|KES/, `${name}: Tümü'de Nairobi`);
    }
    // Tuzla'nın hesap satırı bugünkü gibi
    const tuzla = await kapsamda("tuzla", () => mcp("kasa_raporlari", { baslangic: `${o.ay}-01`, bitis: BUGUN }));
    assert.match((tuzla.hesap as string[])[0], /1 ₺'den küçük fark tutuyor sayılır$/);
  });

  // ---------------------------------------------------------------- (b) Panel asistanı

  test("(b) gunluk_satislar ve asilpos_durumu: Nairobi'nin kasasından, kaynak 'Tutarlar KES'; Tuzla'da kaynak bugünkü gibi", async () => {
    const { putBranchSetting } = await import("../src/server/branch-settings");
    const { ASILPOS_GROUP } = await import("../src/lib/branch-settings/groups");
    await o.db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, "nairobi", { switchDay: "2026-11-01" }, "PN08 testi"));
    try {
      for (const r of [
        await kapsamda("nairobi", () => asistan("gunluk_satislar", { baslangic: o.seed.d1 })),
        await kapsamda(ALL_BRANCHES, () => asistan("gunluk_satislar", { baslangic: o.seed.d1, sube: "Nairobi" })),
      ]) {
        assert.equal(r.kapali, undefined, JSON.stringify(r).slice(0, 300));
        assert.equal(r.sube, "Nairobi");
        // Fikstürün satırı ürüne doğrudan bağlı yazıldı (gerçek akışta yabancı şubenin satırı bağlanmaz, P7): ad değil ciro denetlenir
        assert.deepEqual((r.enCokSatanlar as { ciro: number }[]).map((x) => x.ciro), [KENYA_TUTAR]);
        assert.match(String(r.kaynak), / Tutarlar KES\.$/);
        izsiz(r, "gunluk_satislar");
      }
      const durum = await kapsamda("nairobi", () => asistan("asilpos_durumu", {}));
      assert.equal(durum.kapali, undefined, JSON.stringify(durum).slice(0, 300));
      assert.equal(durum.sube, "Nairobi");
      assert.ok((durum.sonGunler as { zToplam: number }[]).some((d) => d.zToplam === KENYA_TUTAR), JSON.stringify(durum.sonGunler));
      assert.match(String(durum.kaynak), / Tutarlar KES\.$/);
      izsiz(durum, "asilpos_durumu");
    } finally {
      await o.db.delete(s.branchSettings).where(and(eq(s.branchSettings.grp, ASILPOS_GROUP.id), eq(s.branchSettings.branchId, "nairobi")));
    }
    // Türkiye: kaynak metni bugünkü gibi (para birimi eki yok)
    const marina = await kapsamda("marina", () => asistan("asilpos_durumu", {}));
    assert.equal(marina.kaynak, "Ayarlar › AsilPOS kartının verisi (anahtar ve gövde gösterilmez).");
    const satis = await kapsamda("marina", () => asistan("gunluk_satislar", { baslangic: o.seed.d1 }));
    assert.equal(satis.kaynak, "AsilPOS'un gün sonunda gönderdiği satış listesi (pos_daily_sales). Adet ve ciro KDV dahil, indirimden sonra; hizmet (karaoke) satırları ürünlere katılmaz.");
  });

  test("(b) ürüne bağlanmamış AsilPOS satırı: Nairobi'de adlar listelenmez, satır 'bağlı değil' sayılmaz, kartın tek satırı; Marina'da adlar bugünkü gibi", async () => {
    const { putBranchSetting } = await import("../src/server/branch-settings");
    const { ASILPOS_GROUP } = await import("../src/lib/branch-settings/groups");
    // Kartın yabancı kasa için yazdığı satır (src/app/panel/ayarlar/asilpos-card.tsx; ülkenin adı tablodan)
    const satir = `Bu şubenin satırları ürüne bağlanmaz (${ULKELER[KENYA.country as Ulke].ad.tr} kataloğu ayrı).`;
    const yazilan = await o.db
      .insert(s.posDailySales)
      .values([
        { date: o.seed.d1, branchId: "nairobi", posName: "PN08 MAZIWA 500ML", productId: null, qty: 7, revenue: 700 },
        { date: o.seed.d1, branchId: "marina", posName: "PN08 BAGLANMAMIS", productId: null, qty: 9_999, revenue: 300 },
      ])
      .returning({ id: s.posDailySales.id });
    await o.db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, "nairobi", { switchDay: "2026-11-01" }, "PN08 testi"));
    try {
      const satis = await kapsamda("nairobi", () => asistan("gunluk_satislar", { baslangic: o.seed.d1 }));
      assert.equal(satis.kapali, undefined, JSON.stringify(satis).slice(0, 300));
      assert.ok(!("eslesmeyenAdlar" in satis), JSON.stringify(satis));
      assert.equal(satis.urunBaglantisi, satir);
      assert.ok((satis.enCokSatanlar as { urun: string }[]).some((x) => x.urun === "PN08 MAZIWA 500ML"), JSON.stringify(satis.enCokSatanlar));
      const durum = await kapsamda("nairobi", () => asistan("asilpos_durumu", {}));
      for (const alan of ["eslesmeyenAdlar", "ikramdaEslesmeyenAdlar"]) assert.ok(!(alan in durum), alan);
      assert.equal(durum.urunBaglantisi, satir);
      for (const [ne, r] of [
        ["gunluk_satislar", satis],
        ["asilpos_durumu", durum],
      ] as const) {
        // Ürüne bağlama sözleri; kasanın bağlantı durumu ("Bağlantı kapalı") ayrı şeydir, aranmaz
        assert.doesNotMatch(JSON.stringify(r), /bağlı değil|bağlanamayan|bağlayın|Bağla\b/, ne);
        izsiz(r, ne);
      }
      // Türkiye kasası (Marina): eşleşmeyen ad bugünkü gibi listelenir
      const marina = await kapsamda("marina", () => asistan("gunluk_satislar", { baslangic: o.seed.d1 }));
      assert.ok((marina.eslesmeyenAdlar as { ilkler: string[] }).ilkler.includes("PN08 BAGLANMAMIS"), JSON.stringify(marina.eslesmeyenAdlar));
      assert.ok(!("urunBaglantisi" in marina));
      const marinaDurum = await kapsamda("marina", () => asistan("asilpos_durumu", {}));
      assert.ok((marinaDurum.eslesmeyenAdlar as { ilkler: { ad: string }[] }).ilkler.some((x) => x.ad === "PN08 BAGLANMAMIS"), JSON.stringify(marinaDurum.eslesmeyenAdlar));
    } finally {
      await o.db.delete(s.branchSettings).where(and(eq(s.branchSettings.grp, ASILPOS_GROUP.id), eq(s.branchSettings.branchId, "nairobi")));
      for (const r of yazilan) await o.db.delete(s.posDailySales).where(eq(s.posDailySales.id, r.id));
    }
  });

  // ---------------------------------------------------------------- (c) Sesli asistan

  test("(c) sesli asistan: gelir_gider, kacak_kayip, zayi ve hatirlaticilar Nairobi'de açık; tutar şilinle ya da hiç, Türk lirası izi yok", async () => {
    const { ekOkuyucular } = await import("../src/server/asistan-ses/ek-okuyucular");
    const { ekAraclar } = await import("../src/server/asistan-ses/ek-araclar");
    const k = { id: o.users.admin, name: "Yönetici", role: "admin", active: true, sessionVersion: 1, branchId: null, branchActive: null, sinirli: false } as const;
    const araclar = ekAraclar(ekOkuyucular(k, "yazili"));
    const calistir = (kapsam: string, name: string, args: Record<string, unknown>) =>
      kapsamda(kapsam, async () => {
        const t = araclar.find((x) => x.name === name)!;
        return (await (t.run as (a: unknown, c: unknown) => Promise<unknown>)(t.inputSchema.parse(args), { base: "", now: SIMDI, sesKanali: true })) as Record<string, unknown>;
      });
    // İşletme geneli hatırlatıcı (Türk lirası) ve Nairobi'nin kendi hatırlatıcısı
    const [genel, kendi] = await o.db
      .insert(s.reminders)
      .values([
        { title: "PN08 işletme geneli kira", kind: "kira", amount: 45_000, dueDate: "2026-11-30", anchorDate: "2026-11-30", branchId: null },
        { title: "PN08 Nairobi kirası", kind: "kira", amount: 70_000, dueDate: "2026-11-30", anchorDate: "2026-11-30", branchId: "nairobi" },
      ])
      .returning({ id: s.reminders.id });
    try {
      for (const [kapsam, sube] of [
        ["nairobi", undefined],
        [ALL_BRANCHES, "Nairobi"],
      ] as const) {
        const ne = `${kapsam}${sube ? ` / ${sube}` : ""}`;
        const ek = sube ? { sube } : {};
        const gg = await calistir(kapsam, "gelir_gider", { baslangic: o.ay, bitis: o.ay, ...ek });
        assert.deepEqual((gg.aylar as { ciroKdvHaric: number; malMaliyeti: null }[]).map((a) => [a.ciroKdvHaric, a.malMaliyeti]), [[NET, null]], ne);
        assert.equal((gg.toplam as { malMaliyeti: null }).malMaliyeti, null);
        assert.match(String(gg.bilgi), /kayıtlı giderlerle/);
        izsiz(gg, `gelir_gider ${ne}`);

        // Mağazada Kaçak raporu ekranı şubenin para biriminde açık (PN13): bağlantı ona; kafenin hammadde sayımı okunmaz
        const kacak = await calistir(kapsam, "kacak_kayip", ek);
        for (const alan of ["kacakTutari", "fazlaTutari", "netTutar"]) assert.ok(!(alan in kacak), `${ne}: ${alan}`);
        assert.doesNotMatch(JSON.stringify(kacak), /"tutar"|sayılmamış/);
        assert.equal(kacak.panelAdresi, "/panel/raporlar/kacak", ne);
        assert.equal(ekranParadaAcik(String(kacak.panelAdresi), "KES", KENYA), true);
        izsiz(kacak, `kacak_kayip ${ne}`);

        // Aynı şube kafe olsaydı: Kaçak raporu ekranı bu para biriminde kapalı, bağlantı açık olan Kayıp önleme'ye
        await o.db.update(s.branches).set({ businessType: "kafe" }).where(eq(s.branches.id, "nairobi"));
        try {
          const kafe = await calistir(kapsam, "kacak_kayip", ek);
          for (const alan of ["kacakTutari", "fazlaTutari", "netTutar"]) assert.ok(!(alan in kafe), `${ne}, kafe: ${alan}`);
          assert.doesNotMatch(JSON.stringify(kafe), /"tutar"/);
          assert.equal(kafe.panelAdresi, "/panel/raporlar/kayip", `${ne}, kafe`);
          assert.equal(ekranParadaAcik(String(kafe.panelAdresi), "KES"), true);
          assert.equal(ekranParadaAcik("/panel/raporlar/kacak", "KES", { ...KENYA, businessType: "kafe" }), false);
          izsiz(kafe, `kacak_kayip kafe ${ne}`);
        } finally {
          await o.db.update(s.branches).set({ businessType: KENYA.businessType }).where(eq(s.branches.id, "nairobi"));
        }

        const zayi = await calistir(kapsam, "zayi", { baslangic: o.seed.d2, bitis: o.seed.d1, ...ek });
        const zayiTuru = (zayi.turler as { tur: string; kalemler: { ad: string; miktar: number }[] }[])[0];
        assert.deepEqual(zayiTuru.kalemler, [{ ad: "Nairobi Espresso", miktar: 777, birim: "adet" }], ne);
        izsiz(zayi, `zayi ${ne}`);

        const hat = await calistir(kapsam, "hatirlaticilar", ek);
        const adlar = (hat.kiraVeFatura as { ad: string; tutar: number }[]).map((h) => [h.ad, h.tutar]);
        assert.deepEqual(adlar, [["PN08 Nairobi kirası", 70_000]], `${ne}: yalnız şubenin kendi hatırlatıcısı`);
        // Ödemeler ekranı bu para biriminde kapalı (işletme geneli): bağlantı yok
        assert.ok(!("panelAdresi" in hat), `${ne}: ${JSON.stringify(hat)}`);
        izsiz(hat, `hatirlaticilar ${ne}`);
      }
      // Tümü'de işletme geneli hatırlatıcı bugünkü gibi
      const tumu = await calistir(ALL_BRANCHES, "hatirlaticilar", {});
      assert.ok((tumu.kiraVeFatura as { ad: string }[]).some((h) => h.ad === "PN08 işletme geneli kira"));
      assert.equal(tumu.panelAdresi, "/panel/hatirlaticilar");
      // Türkiye şubesinde kaçak raporunun bağlantısı bugünkü gibi
      assert.equal((await calistir("tuzla", "kacak_kayip", {})).panelAdresi, "/panel/raporlar/kacak");
    } finally {
      await o.db.delete(s.reminders).where(eq(s.reminders.id, genel.id));
      await o.db.delete(s.reminders).where(eq(s.reminders.id, kendi.id));
    }
  });
});
