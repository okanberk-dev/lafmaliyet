// Ekran dışı çıktılar ve para birimi (P6; plan: AsilPOS deposunun docs/09-KENYA-PERAKENDE.md §5.1; docs/SUBE.md › Tümü ve
// para birimi › Ekran dışı çıktılar; docs/BILDIRIMLER.md › Başka para birimli şubenin alıcısı). Türkiye altınının
// veritabanı (tests/helpers/para-altin-db.ts) ve "Kenya şubesi var, verisi var" eki (Nairobi, KES; işaretli tutar 777.777):
//
// (a) Sabah özetinin alıcıları (PN09): Nairobi'ye bağlı alıcı Nairobi'nin AYRI e-postasını alır (şubenin parasıyla, yalnız o
//     para biriminde açık bölümlerle: bugün kontrol listeleri ve personel belgeleri; ₺ ve "TL" yok), [tuzla, nairobi]
//     alıcısı Tuzla'nın e-postasını da alır, [tuzla, marina] ve işletme geneli alıcı firmaya giden e-postada kalır; Türk
//     lirası e-postalarında Nairobi'nin adı ve tutarı yok. Adreslerin hepsi Nairobi'ye bağlıyken "adres yok" denmez; Türk
//     lirası haberinin gidecek adresi olmadığı söylenir. Önizleme aynı kural (Nairobi seçiliyken Nairobi'nin e-postası).
//     Haftalık özet: işletme geneli özette Nairobi'nin adı ve tutarı yok, alıcıları yöneticiler; Nairobi'nin ayrı özeti
//     şubenin parasıyla (kasa ve kontrol listeleri), haftada bir kez, şubenin kaydıyla. PN09-eksik: adreslerin hepsi
//     Nairobi'ye bağlıyken Nairobi'nin kendi belge uyarısı "Türk lirası özetine adres yok" doğurmaz; Nairobi'nin e-postası
//     düşünce firmaya giden e-posta belgeyi yinelemez (Nairobi'nin anahtarı şube ekli); şubesi Nairobi olan eski ödeme
//     kalemi hiçbir e-postaya girmez, Günlük işler ve önizleme söyler. Türk lirası şubesinin yalnız ek kutudan gelen haberi
//     (Tuzla'nın belgesi) için "adres yok" uyarısı sürer. Nairobi'nin haftalık özeti, sabah e-postasının bugün bildirdiği
//     kontrol listesini şubenin kendi özeti varsa şube ekli anahtarla, yoksa firmaya giden e-postanın anahtarıyla arar.
// (b) Nairobi kapsamında (seçili ya da adıyla sorulan) MCP, asistan, işlem kartı, dışa aktarım ve muhasebe paketi kapalı
//     metni verir: hiçbir tutar, "₺" ve "TL" yok. "Tümü"de Nairobi'nin tutarı yok. PN08'den beri hazır ekranların okuma
//     araçları (ay özeti, kasa raporları, günlük satışlar, AsilPOS durumu; sesli asistanın gelir-gider, kaçak, zayi,
//     hatırlatıcılar) Nairobi'de şilinle açık: tests/asistan-yabanci-para-db.test.ts. PN10'dan beri hazır ekranlara yazan
//     kasadan çıkan ve harcama kartları ile dışa aktarım dosyası da Nairobi'de şilinle açık (tests/yabanci-kart-dosya-db.test.ts);
//     "Tümü"den adıyla istenen Nairobi kaydı başka para birimi metniyle reddedilir. Muhasebe paketi kapalı kalır.
// (c) Para dışı araç (vardiya, vardiya kartı) "Tümü"de Nairobi'yi göstermeye devam eder; Nairobi kapsamında açık.
// (d) Kasa raporu e-postası Nairobi'de KES ile gider (P8a; ₺ ve "TL" yok); gün sonu e-postası Nairobi için tetiklenmez
//     (günü kabul edilmez: tests/asilpos-gun-para-birimi-db.test.ts).
// (e) P8b-3: asistanın Bugün özeti, bekleyen işleri ve gün sonu Nairobi'de açık, şilinle; zil Nairobi seçiliyken satırın
//     şubesinin para biriminde (kasa düzeltme isteği KES), maliyet modelinin satırı yok, kapalı ekrana giden satır yok.
//
// PARA_CIKTI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: PARA_CIKTI_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/para-cikti-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, mock, test } from "node:test";

import { and, eq, inArray, like } from "drizzle-orm";

import { ALL_BRANCHES } from "../src/lib/branches";
import * as s from "../src/server/db/schema";

import { BUGUN, girisYap, KENYA_IZ, kur, PAZARTESI, SIMDI, type Ortam } from "./helpers/para-altin-db";

const URL_ = process.env.PARA_CIKTI_TEST_DATABASE_URL;

/** Çıktıda hiçbir tutar ve para işareti yok (kapalı yanıt yalnız şubenin adını ve para biriminin kodunu taşır) */
function tutarsiz(v: unknown, ne: string): void {
  const t = JSON.stringify(v);
  assert.doesNotMatch(t, /\d/, `${ne}: rakam var: ${t.slice(0, 300)}`);
  assert.doesNotMatch(t, /₺|\bTL\b/, `${ne}: Türk lirası işareti var: ${t.slice(0, 300)}`);
}
const KAPALI = /^Nairobi başka para birimiyle \(KES\) çalışıyor; .+ henüz bu para biriminde (verilmiyor|hazırlanamıyor)\.$/;

/** Mağazanın raporu: yönetici alsa da L'Affogato'nun adı, logosu ve gönderen adı yok (docs/BILDIRIMLER.md › E-postanın markası) */
const markasiz = (g: { from: string; subject: string; html: string; text: string }) => {
  assert.match(g.from, /^Asil Panel </, g.subject);
  assert.doesNotMatch(`${g.subject}\n${g.html}\n${g.text}`, /Affogato|logo-wordmark/, g.subject);
};

describe("ekran dışı çıktılar ve para birimi (P6), Kenya şubesi var", { skip: !URL_ && "PARA_CIKTI_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;

  before(async () => {
    o = await kur(URL_!, `laffogato_para_cikti_${process.pid}`, "verili");
  });
  after(async () => {
    await o?.kapat();
  });

  /** Yönetici, seçici `k`, okumanın kapsamı `k` */
  async function kapsamda<T>(k: string, fn: () => Promise<T>): Promise<T> {
    await girisYap(o, o.users.admin, k);
    const { withBranchScope } = await import("../src/server/branch-scope");
    return withBranchScope(k, fn);
  }

  // ---------------------------------------------------------------- (b) MCP

  const mcpAraclari = (ay: string) =>
    [
      ["urun_karliligi", { ay }],
      ["zam_etkisi", {}],
      ["tedarikci_ozeti", {}],
      ["odemeler", { nakitPlani: true }],
    ] as const;

  async function mcp(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const { TOOLS } = await import("../src/server/mcp/tools");
    const t = TOOLS.find((x) => x.name === name)!;
    return (t.run as (a: unknown, c: unknown) => Promise<Record<string, unknown>>)(t.inputSchema.parse(args), { base: "https://panel.test", now: SIMDI });
  }

  test("(b) MCP: Nairobi seçiliyken ve `sube: Nairobi` ile tutar taşıyan araç kapalı; arama açık; Tümü'de Nairobi yok", async () => {
    for (const [name, args] of mcpAraclari(o.ay)) {
      for (const [ne, sonuc] of [
        ["seçili", await kapsamda("nairobi", () => mcp(name, args))],
        ["adıyla", await kapsamda(ALL_BRANCHES, () => mcp(name, { ...args, sube: "Nairobi" }))],
      ] as const) {
        assert.deepEqual(Object.keys(sonuc).sort(), ["kapali", "kapsam"], `${name} ${ne}: ${JSON.stringify(sonuc).slice(0, 200)}`);
        assert.equal(sonuc.kapsam, "Nairobi");
        assert.match(String(sonuc.kapali), KAPALI);
        tutarsiz(sonuc, `${name} ${ne}`);
      }
      const tumu = JSON.stringify(await kapsamda(ALL_BRANCHES, () => mcp(name, args)));
      assert.doesNotMatch(tumu, KENYA_IZ, `${name}: Tümü'de Nairobi'nin tutarı`);
      assert.doesNotMatch(tumu, /Nairobi/, `${name}: Tümü'de Nairobi`);
    }
    // Arama para dışı: Nairobi seçiliyken de açık (şube parametresi yok, firma geneli)
    const ara = await kapsamda("nairobi", () => mcp("ara", { metin: "Latte" }));
    assert.equal(ara.kapali, undefined);
  });

  // ---------------------------------------------------------------- (b, c) Asistan

  async function asistan(name: string, args: Record<string, unknown>): Promise<unknown> {
    const { ASSISTANT_TOOLS } = await import("../src/server/ai/assistant/tools");
    const t = ASSISTANT_TOOLS.find((x) => x.name === name);
    assert.ok(t, `asistan aracı yok: ${name}`);
    try {
      return await (t.run as (a: unknown, c: unknown) => Promise<unknown>)(t.inputSchema.parse(args), { base: "", now: SIMDI });
    } catch (e) {
      return { hata: (e as Error).message };
    }
  }

  const PARA_ARACLARI: [string, Record<string, unknown>][] = [
    ["stok_durumu", {}],
    ["stok_donemi", {}],
    ["stok_hareketleri", {}],
    ["parasut_bekleyenler", {}],
    ["urun_karliligi", {}],
    ["tedarikci_ozeti", {}],
  ];

  test("(b) asistan: Nairobi seçiliyken tutar taşıyan her araç kapalı metni verir (tutar yok)", async () => {
    for (const [name, args] of PARA_ARACLARI) {
      const r = (await kapsamda("nairobi", () => asistan(name, args))) as Record<string, unknown>;
      assert.equal(r.kapsam, "Nairobi", `${name}: ${JSON.stringify(r).slice(0, 300)}`);
      assert.match(String(r.kapali), KAPALI, name);
      tutarsiz(r, name);
    }
  });

  test("(c) asistan: Nairobi'nin müdürü stok araçlarının tutarsız görünümünü alır (kapı yalnız yöneticinin görünümünde)", async () => {
    const [mudur] = await o.db.insert(s.users).values({ name: "Nairobi Müdürü", email: "nairobi-mudur@ornek.com", role: "manager", branchId: "nairobi", passwordHash: "x" }).returning({ id: s.users.id });
    try {
      await girisYap(o, mudur.id, "nairobi");
      const { withBranchScope } = await import("../src/server/branch-scope");
      for (const name of ["stok_durumu", "stok_hareketleri"]) {
        const r = (await withBranchScope("nairobi", () => asistan(name, {}))) as Record<string, unknown>;
        assert.equal(r.kapali, undefined, `${name}: ${JSON.stringify(r).slice(0, 300)}`);
        assert.equal(r.sube, "Nairobi", name);
        assert.doesNotMatch(JSON.stringify(r), /tutarKdvHaric|toplamDegerKdvHaric|₺|\bTL\b/, name);
        assert.doesNotMatch(JSON.stringify(r), KENYA_IZ, name);
      }
    } finally {
      await o.db.delete(s.users).where(eq(s.users.id, mudur.id));
    }
  });

  test("(b) asistan: Tümü'de şubeyi adıyla soran para aracı Nairobi'de kapalı; şube sorusu Nairobi'yi saymaz", async () => {
    for (const [name, args] of [
      ["urun_karliligi", { sube: "nairobi" }],
      ["stok_durumu", { sube: "Nairobi" }],
      ["stok_hareketleri", { sube: "Nairobi" }],
    ] as const) {
      const r = (await kapsamda(ALL_BRANCHES, () => asistan(name, args))) as Record<string, unknown>;
      assert.match(String(r.kapali), KAPALI, `${name}: ${JSON.stringify(r).slice(0, 300)}`);
      tutarsiz(r, name);
    }
    // Tümü'de şube sorusu ana para birimindeki kasalarla
    const soru = (await kapsamda(ALL_BRANCHES, () => asistan("stok_donemi", {}))) as { hata: string };
    assert.match(soru.hata, /Tuzla ya da Marina\); şubeleri birleştirme/);
    assert.doesNotMatch(soru.hata, /Nairobi/);
    const tahmin = (await kapsamda(ALL_BRANCHES, () => asistan("stok_tahmini", {}))) as { not: string };
    assert.match(tahmin.not, /Tuzla ya da Marina şubesini belirtin/);
  });

  test("(c) para dışı: vardiya Tümü'de Nairobi'yi gösterir, Nairobi seçiliyken açık; tahmini stok Nairobi'de açık", async () => {
    const tumu = (await kapsamda(ALL_BRANCHES, () => asistan("vardiya", {}))) as { subeler: { sube: string }[] };
    assert.deepEqual(
      tumu.subeler.map((x) => x.sube),
      ["Tuzla", "Marina", "Nairobi"],
    );
    const nairobi = (await kapsamda("nairobi", () => asistan("vardiya", {}))) as { subeler: { sube: string }[]; kapali?: string };
    assert.equal(nairobi.kapali, undefined);
    assert.deepEqual(
      nairobi.subeler.map((x) => x.sube),
      ["Nairobi"],
    );
    const tahmin = (await kapsamda("nairobi", () => asistan("stok_tahmini", {}))) as Record<string, unknown>;
    assert.equal(tahmin.kapali, undefined);
    assert.equal(tahmin.sube, "Nairobi");
    assert.doesNotMatch(JSON.stringify(tahmin), /₺|\bTL\b/);
  });

  // ---------------------------------------------------------------- (b) Sesli asistanın kendi araçları

  test("(b) sesli asistan: kendi araçları ikinci kilitle; şubenin büyük harfle ya da kimliğiyle sorulması Nairobi'yi açmaz; para dışı araç açık", async () => {
    const { ekOkuyucular } = await import("../src/server/asistan-ses/ek-okuyucular");
    const { ekAraclar } = await import("../src/server/asistan-ses/ek-araclar");
    const k = { id: o.users.admin, name: "Yönetici", role: "admin", active: true, sessionVersion: 1, branchId: null, branchActive: null, sinirli: false } as const;
    const araclar = ekAraclar(ekOkuyucular(k, "yazili"));
    const calistir = async (name: string, args: Record<string, unknown>): Promise<unknown> => {
      const t = araclar.find((x) => x.name === name)!;
      try {
        return await kapsamda(ALL_BRANCHES, () => (t.run as (a: unknown, c: unknown) => Promise<unknown>)(t.inputSchema.parse(args), { base: "", now: SIMDI, sesKanali: true }));
      } catch (e) {
        return { hata: (e as Error).message };
      }
    };
    for (const [name, args] of [
      ["receteler", { urun: "Latte" }],
      ["faturalar", {}],
      ["neden_dustu", {}],
    ] as const) {
      // Aracın çözücüsü (mcpBranchScope) kimliği ve adı küçük harfle (tr) birebir arar: üçü de Nairobi'ye çözülür
      for (const sube of ["NAİROBİ", "nairobi", "Nairobi"]) {
        const r = (await calistir(name, { ...args, sube })) as { hata?: string };
        assert.match(String(r.hata), KAPALI, `${name} ${sube}: ${JSON.stringify(r).slice(0, 300)}`);
        tutarsiz(r, `${name} ${sube}`);
      }
    }
    const stok = (await calistir("hammadde_stok", { sube: "NAİROBİ" })) as { hata?: string };
    assert.ok(!stok.hata || !KAPALI.test(stok.hata), JSON.stringify(stok).slice(0, 300));
  });

  // ---------------------------------------------------------------- (e) Asistanın para birimine hazır araçları ve zil (P8b-3)

  /** Şilinli çıktı: "₺" ve kelime "TL" yok */
  const silinli = (v: unknown, ne: string) => assert.doesNotMatch(JSON.stringify(v), /₺|\bTL\b/, `${ne}: ${JSON.stringify(v).slice(0, 300)}`);

  test("(e) asistan: Bugün özeti, bekleyen işler ve gün sonu Nairobi'de açık, şilinle; Tümü'de adıyla sorulan gün sonu da", async () => {
    for (const [name, args] of [
      ["bugun_ozeti", {}],
      ["bekleyen_isler", {}],
      ["gun_sonu", { baslangic: o.seed.d1 }],
    ] as const) {
      const r = (await kapsamda("nairobi", () => asistan(name, args))) as Record<string, unknown>;
      assert.equal(r.kapali, undefined, `${name}: ${JSON.stringify(r).slice(0, 300)}`);
      assert.equal(r.hata, undefined, `${name}: ${JSON.stringify(r).slice(0, 300)}`);
      silinli(r, name);
    }
    // Gün sonu: Nairobi AsilPOS'a geçmiş sayılınca fikstürün saklı günü (777.777 KES) okunur, şilinle; kaynak metni para
    // birimini kodla söyler (Nairobi'nin günü bugün kabul edilmez, P12: gün doğrudan yazıldı)
    const { putBranchSetting } = await import("../src/server/branch-settings");
    const { ASILPOS_GROUP } = await import("../src/lib/branch-settings/groups");
    await o.db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, "nairobi", { switchDay: "2026-11-01" }, "P8b-3 testi"));
    try {
      for (const r of [
        await kapsamda("nairobi", () => asistan("gun_sonu", { baslangic: o.seed.d1 })),
        await kapsamda(ALL_BRANCHES, () => asistan("gun_sonu", { baslangic: o.seed.d1, sube: "Nairobi" })),
      ] as Record<string, unknown>[]) {
        const t = JSON.stringify(r);
        assert.equal(r.kapali, undefined, t.slice(0, 300));
        silinli(r, "gun_sonu");
        assert.match(t, /"zToplam":777777\b/, t.slice(0, 600));
        assert.match(t, /Tutarlar KES/);
      }
    } finally {
      await o.db.delete(s.branchSettings).where(and(eq(s.branchSettings.grp, ASILPOS_GROUP.id), eq(s.branchSettings.branchId, "nairobi")));
    }
    // Tuzla'da kaynak metni bugünkü gibi
    const tuzla = await kapsamda("tuzla", () => asistan("gun_sonu", { baslangic: o.seed.d1 }));
    assert.match(JSON.stringify(tuzla), /Tutarlar TL/);
    assert.doesNotMatch(JSON.stringify(tuzla), KENYA_IZ);
  });

  test("(e) zil: Nairobi seçiliyken kasa satırı şilinle, istek satırı şilinle; maliyet modelinin satırı ve kapalı ekrana satır yok; Tümü'de istek satırı yine şilinle", async () => {
    const { loadPanelNotifications } = await import("../src/server/actions/notifications");
    const { ekranParadaAcik } = await import("../src/lib/ekran-para");
    const { revisionDataOf } = await import("../src/lib/cash-report");
    const { cashDaySubject } = await import("../src/lib/cash-requests");
    // Nairobi'nin dünkü raporuna personelin düzeltme önerisi (sayılan nakit 1.000 şilin fazla)
    const [rep] = await o.db.select().from(s.cashReports).where(and(eq(s.cashReports.branchId, "nairobi"), eq(s.cashReports.date, o.seed.d1)));
    assert.ok(rep, "Nairobi'nin dünkü raporu");
    const base = revisionDataOf(rep);
    const proposed = { ...base, countedCash: (base.countedCash ?? 0) + 1_000, countedBy: o.users.admin, countedByName: "Nairobi Kasa" };
    const [istek] = await o.db
      .insert(s.staffRequests)
      .values({ kind: "kasa-duzeltme", subject: cashDaySubject(o.seed.d1, "nairobi"), day: o.seed.d1, title: "Kasa düzeltmesi", payload: { date: o.seed.d1, reportId: rep.id, baseRevision: rep.revision, base, baseCountedBy: null, proposed, gate: "kilitli" }, requestedBy: o.users.admin, requestedByName: "Nairobi Kasa" })
      .returning({ id: s.staffRequests.id });
    try {
      const istekSatiri = (rows: { title: string; body: string }[]) => rows.find((r) => /kasa raporu: düzeltme önerisi/.test(r.title));
      const duz = (x: string) => x.replaceAll("\u00a0", " ");
      await girisYap(o, o.users.admin, "nairobi");
      const nairobi = await loadPanelNotifications();
      silinli(nairobi, "Nairobi zili");
      // Kasa satırı (açılış devirle tutmuyor) şubenin para biriminde
      const kasa = nairobi.find((r) => r.group === "kasa" && /Nairobi/.test(r.title));
      assert.ok(kasa, `kasa satırı yok: ${JSON.stringify(nairobi).slice(0, 400)}`);
      assert.match(duz(kasa.body), /açılış 7\.777 KES, önceki devir 785\.554 KES/);
      // İstek satırı Onaylar'a gider: şubenin para biriminde
      assert.match(duz(istekSatiri(nairobi)?.body ?? ""), /Sayılan nakit 785\.554 KES → 786\.554 KES/, JSON.stringify(nairobi).slice(0, 400));
      // Maliyet modeli Türk lirası: satırları (uyarılar, ay sonu, zam, okunamadı) Nairobi'de kurulmaz
      assert.deepEqual(nairobi.filter((r) => /^uyari-(\d{4}-\d{2}|zam|aysonu|model)-/.test(r.id)).map((r) => r.id), []);
      // Kapalı ekrana giden satır yok (Bugün'ün kuralı)
      for (const r of nairobi) if (r.href) assert.ok(ekranParadaAcik(r.href.split("?")[0], "KES"), `${r.id} → ${r.href}`);
      // Tümü: Nairobi'nin satırı yine şilinle (satırın şubesi), Türkiye'ninkiler Türk lirasıyla
      await girisYap(o, o.users.admin, ALL_BRANCHES);
      const tumu = await loadPanelNotifications();
      assert.match(duz(istekSatiri(tumu)?.body ?? ""), /Sayılan nakit 785\.554 KES → 786\.554 KES/, JSON.stringify(tumu).slice(0, 400));
      assert.doesNotMatch(istekSatiri(tumu)?.body ?? "", /₺/);
      // Tuzla seçiliyken Nairobi'nin isteği görünmez
      await girisYap(o, o.users.admin, "tuzla");
      assert.equal(istekSatiri(await loadPanelNotifications()), undefined);
    } finally {
      await o.db.delete(s.staffRequests).where(eq(s.staffRequests.id, istek.id));
    }
  });

  test("(e) gün sonu e-postaları: gönderen şubenin para birimini okur; doğrudan yazılmış Nairobi günü şilinle gider", async () => {
    // Nairobi'nin günü bugün kabul edilmez (P12; (d)): fikstürün doğrudan yazdığı gün ve geçiş günüyle gönderen sınanır
    const { saveCashSettings } = await import("../src/server/data/cash-reports");
    const { putBranchSetting } = await import("../src/server/branch-settings");
    const { ASILPOS_GROUP } = await import("../src/lib/branch-settings/groups");
    const gun = await import("../src/server/asilpos/gun-sonu");
    await saveCashSettings({ recipients: ["kasa-nairobi@ornek.com"], emailEnabled: true, staffRecipients: ["calisan-nairobi@ornek.com"], staffAmounts: true }, "nairobi");
    await o.db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, "nairobi", { switchDay: "2026-11-01" }, "P8b-3 testi"));
    try {
      const bas = o.giden.length;
      assert.equal(await gun.sendDayEndEmail(o.db, o.seed.d1, "nairobi", "human", SIMDI, { noPavoWait: true }), "sent");
      assert.equal(await gun.sendStaffDayEnd(o.db, o.seed.d1, "nairobi", SIMDI), "sent");
      const giden = o.giden.slice(bas);
      assert.deepEqual(
        giden.map((g) => g.to),
        [["kasa-nairobi@ornek.com"], ["calisan-nairobi@ornek.com"]],
      );
      for (const g of giden) {
        const t = `${g.subject}\n${g.html}\n${g.text}`.replaceAll("\u00a0", " ");
        assert.doesNotMatch(t, /₺|\bTL\b/, g.subject);
        // Hesabı olmayan alıcı mağazanın dilinde okur
        assert.match(t, /777,777 KES/, g.subject);
        assert.doesNotMatch(t, /\d\.\d+ KES/, `${g.subject}: şilinde kesir yok`);
      }
      assert.match(giden[0].subject, /Nairobi/);
      for (const g of giden) markasiz(g);
    } finally {
      await o.db.delete(s.branchSettings).where(and(eq(s.branchSettings.grp, ASILPOS_GROUP.id), eq(s.branchSettings.branchId, "nairobi")));
      await o.db.delete(s.asilposDayEnds).where(eq(s.asilposDayEnds.branchId, "nairobi"));
      await o.db.delete(s.notificationLog).where(eq(s.notificationLog.branchId, "nairobi"));
    }
  });

  // ---------------------------------------------------------------- (b, c) İşlem kartları

  async function kart(scope: string, op: string, input: Record<string, unknown>): Promise<{ ok: true } | { hata: string }> {
    const { PREVIEWS } = await import("../src/server/assistant-ops/preview");
    const { OP_INPUTS } = await import("../src/lib/assistant/op-specs");
    const { listBranches } = await import("../src/server/branches");
    const ops = PREVIEWS as unknown as Record<string, { preview: (i: unknown, c: unknown) => Promise<unknown> }>;
    const ctx = { userId: o.users.admin, scope, branches: await listBranches(), now: SIMDI };
    try {
      await ops[op].preview((OP_INPUTS as unknown as Record<string, { parse: (v: unknown) => unknown }>)[op].parse(input), ctx);
      return { ok: true };
    } catch (e) {
      return { hata: (e as Error).message };
    }
  }

  test("(b) işlem kartları: Nairobi'de hazır olmayan tutarlı kart açılmaz ve hiçbir tutar yazmaz; hazır kart şilinle; Tümü'de şube sorusu Nairobi'yi saymaz", async () => {
    const [urun] = await o.db.select({ name: s.products.name, size: s.products.size }).from(s.products).orderBy(s.products.id).limit(1);
    const [ham] = await o.db.select({ name: s.ingredients.name }).from(s.ingredients).where(eq(s.ingredients.active, true)).orderBy(s.ingredients.id).limit(1);
    const kartlar: [string, Record<string, unknown>][] = [
      ["urun_fiyati_degistir", { urun: urun.name, boy: urun.size, yeniFiyat: 123.5 }],
      ["hatirlatici_ekle", { baslik: "Kira", tur: "kira", tutar: 12_500, ilkTarih: "2026-12-01", tekrar: "monthly" }],
      ["hatirlatici_odendi", { hatirlatici: "Kira" }],
      ["hammadde_fiyati_degistir", { hammadde: ham.name, paketFiyati: 45.5 }],
      ["zayi_ikram_ekle", { tur: "zayi", urun: urun.name, boy: urun.size, miktar: 2, tarih: o.seed.d1 }],
      ["mal_girisi_ekle", { hammadde: ham.name, miktar: 3, tarih: o.seed.d1 }],
      ["fatura_odendi", { tedarikci: "Marina Süt AŞ", durum: "odendi", odemeSekli: "havale" }],
      // Personel ve reçete kartları (AS1-5): Maaşlar ve reçete maliyeti Türk lirası
      ["personel_ise_giris", { kisi: "Nairobi Kasiyer", tur: "tam_zamanli", netMaas: 45_000 }],
      ["personel_bitis_ayi", { kisi: "Nairobi Kasiyer", sonAy: o.ay }],
      ["personel_ucret_degistir", { kisi: "Nairobi Kasiyer", netMaas: 47_000, kapsam: "bu_aydan_itibaren" }],
      ["recete_degisikligi_oner", { urun: urun.name, boy: urun.size, hammadde: ham.name, miktar: 12 }],
    ];
    for (const [op, input] of kartlar) {
      const r = await kart("nairobi", op, input);
      assert.ok("hata" in r, `${op}: Nairobi'de kart açıldı`);
      assert.match(r.hata, KAPALI, op);
      tutarsiz(r, op);
    }
    // PN10: hazır ekranlara yazan kartlar Nairobi'de açılır (şilinle; ayrıntısı tests/yabanci-kart-dosya-db.test.ts)
    for (const [op, input] of [
      ["kasadan_cikan_ekle", { tur: "harcama", tutar: 250, yer: "Market", belge: "fis", harcamalaraYaz: false }],
      ["harcama_ekle", { kategori: "Temizlik", tutar: 480, tarih: o.seed.d1 }],
    ] as const) {
      const r = await kart("nairobi", op, input);
      assert.deepEqual(r, { ok: true }, op);
    }
    // Tümü'de şubeyi adıyla soran kart: hazır olmayan kapalı metinle, hazır kart başka para birimi metniyle (tutar yok)
    const { BASKA_PARA_KAYDI } = await import("../src/lib/yabanci-rapor");
    for (const [op, input, metin] of [
      ["kasadan_cikan_ekle", { sube: "Nairobi", tur: "harcama", tutar: 250, yer: "Market", belge: "fis", harcamalaraYaz: false }, BASKA_PARA_KAYDI],
      ["harcama_ekle", { sube: "Nairobi", kategori: "Temizlik", tutar: 480, tarih: o.seed.d1 }, BASKA_PARA_KAYDI],
      ["mal_girisi_ekle", { sube: "Nairobi", hammadde: ham.name, miktar: 3, tarih: o.seed.d1 }, KAPALI],
    ] as const) {
      const r = await kart(ALL_BRANCHES, op, input);
      assert.ok("hata" in r && (typeof metin === "string" ? r.hata === metin : metin.test(r.hata)), `${op}: ${JSON.stringify(r)}`);
      tutarsiz(r, op);
    }
    const soru = await kart(ALL_BRANCHES, "kasadan_cikan_ekle", { tur: "harcama", tutar: 250, yer: "Market", belge: "fis", harcamalaraYaz: false });
    assert.ok("hata" in soru && /\(Tuzla, Marina\); kendin seçme/.test(soru.hata), JSON.stringify(soru));
  });

  test("(c) vardiya kartı para dışı: Tümü'de şube sorusu Nairobi'yi de sayar, Nairobi'de kapanmaz", async () => {
    const input = { kisi: "Nairobi Kasiyer", gunler: [{ gun: o.seed.d1, metin: "09-17" }] };
    const soru = await kart(ALL_BRANCHES, "vardiya_hucre_yaz", input);
    assert.ok("hata" in soru && /\(Tuzla, Marina, Nairobi\); kendin seçme/.test(soru.hata), JSON.stringify(soru));
    const nairobi = await kart("nairobi", "vardiya_hucre_yaz", input);
    assert.ok(!("hata" in nairobi) || !KAPALI.test(nairobi.hata), JSON.stringify(nairobi));
  });

  // ---------------------------------------------------------------- (b) Dosyalar

  test("(b) muhasebe paketi: Nairobi 409 ve açıklama (tutar yok); Tümü dosyası 200. Dışa aktarım Nairobi'de şilinle 200 (PN10)", async () => {
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    const { GET: disa } = await import("../src/app/api/export/route");
    const { GET: paket } = await import("../src/app/api/muhasebe/paket/route");
    const nairobiDosyasi = await disa({ nextUrl: new URL(`http://panel.test/api/export?ay=${o.ay}&sube=nairobi`) } as never);
    assert.equal(nairobiDosyasi.status, 200);
    assert.equal(nairobiDosyasi.headers.get("Content-Disposition"), `attachment; filename="asil-panel-${o.ay}-nairobi.xlsx"`);
    assert.equal((await disa({ nextUrl: new URL(`http://panel.test/api/export?ay=${o.ay}`) } as never)).status, 200);
    for (const [ne, get, yol] of [["muhasebe paketi", paket, "/api/muhasebe/paket"]] as const) {
      const res = await get({ nextUrl: new URL(`http://panel.test${yol}?ay=${o.ay}&sube=nairobi`) } as never);
      assert.equal(res.status, 409, ne);
      assert.equal(res.headers.get("Content-Type"), "text/plain; charset=utf-8");
      assert.equal(res.headers.get("Content-Disposition"), null);
      const metin = await res.text();
      assert.match(metin, KAPALI, ne);
      tutarsiz(metin, ne);
      const tumu = await get({ nextUrl: new URL(`http://panel.test${yol}?ay=${o.ay}`) } as never);
      assert.equal(tumu.status, 200, ne);
    }
    // Paketin yükleyicisi de reddeder (uçtan başka çağıran Türk lirasıyla dosya kuramaz)
    const { loadPackageData, PaketKapali } = await import("../src/server/muhasebe/paket");
    await assert.rejects(
      () => loadPackageData(o.ay, SIMDI, "nairobi"),
      (e: unknown) => e instanceof PaketKapali && KAPALI.test((e as Error).message),
    );
    const d = await loadPackageData(o.ay, SIMDI, ALL_BRANCHES);
    assert.doesNotMatch(JSON.stringify(d), KENYA_IZ);
  });

  // ---------------------------------------------------------------- (d) Gün sonu ve kasa raporu e-postası

  test("(d) kasa raporu e-postası Nairobi'de KES; gün sonu e-postası Nairobi için tetiklenmez", async () => {
    // Elle girilmiş (fikstürde doğrudan yazılmış) Nairobi raporunun yeniden gönderimi P8a'da açık: şubenin para biriminde
    const { saveCashSettings } = await import("../src/server/data/cash-reports");
    await saveCashSettings({ recipients: ["kasa-nairobi@ornek.com"], emailEnabled: true }, "nairobi");
    const [rapor] = await o.db.select({ id: s.cashReports.id }).from(s.cashReports).where(eq(s.cashReports.branchId, "nairobi")).limit(1);
    await girisYap(o, o.users.admin, "nairobi");
    const { resendCashReportEmail } = await import("../src/server/actions/cash-report");
    const once = o.giden.length;
    const r = await resendCashReportEmail(rapor.id);
    assert.equal(r.ok, true, JSON.stringify(r));
    const kasa = o.giden.slice(once);
    assert.equal(kasa.length, 1);
    assert.deepEqual(kasa[0].to, ["kasa-nairobi@ornek.com"]);
    assert.doesNotMatch(`${kasa[0].subject} ${kasa[0].html} ${kasa[0].text}`, /₺|\bTL\b/);
    assert.match(kasa[0].text, /KES/);
    markasiz(kasa[0]);
    // Deneme e-postası da şubenin markasıyla
    const { sendCashTestEmail } = await import("../src/server/actions/cash-report");
    const deneme = o.giden.length;
    const d = await sendCashTestEmail("nairobi");
    assert.equal(d.ok, true, JSON.stringify(d));
    markasiz(o.giden[deneme]);
    const bas = o.giden.length;
    // AsilPOS günü: Nairobi'nin d2 günü kasadan gelmedi (P12'den beri kabul edilir; kabul edilen günün e-postası
    // tests/para-sizinti-gun-db.test.ts), saklanan gün olmadığı için geçiş günü verilse de gün sonu e-postası oluşmaz
    const { putBranchSetting } = await import("../src/server/branch-settings");
    const { ASILPOS_GROUP } = await import("../src/lib/branch-settings/groups");
    await o.db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, "nairobi", { switchDay: "2026-11-01" }, "P6 testi"));
    const { sendDayEndEmail } = await import("../src/server/asilpos/gun-sonu");
    assert.equal(await sendDayEndEmail(o.db, o.seed.d2, "nairobi", "human", SIMDI, { noPavoWait: true }), "skipped");
    await o.db.delete(s.branchSettings).where(and(eq(s.branchSettings.grp, ASILPOS_GROUP.id), eq(s.branchSettings.branchId, "nairobi")));
    assert.equal(o.giden.length, bas, "Nairobi için gün sonu e-postası gitti");
  });

  // ---------------------------------------------------------------- (a) Haftalık özet

  test("(a) haftalık özet: işletme geneli, Nairobi'nin adı ve tutarı yok; alıcıları yöneticiler (şubeye bağlı alıcıdan bağımsız)", async () => {
    const { buildWeekly } = await import("../src/server/weekly/collect");
    const { renderWeekly } = await import("../src/server/notify/weekly-template");
    const { weeklyRecipients } = await import("../src/server/weekly/send");
    mock.timers.setTime(PAZARTESI.getTime());
    try {
      const { summary } = await buildWeekly(PAZARTESI, { budgetMs: 60_000 });
      const e = renderWeekly(summary, { today: summary.week.day });
      for (const t of [JSON.stringify(summary), e.html, e.text, e.subject]) {
        assert.doesNotMatch(t, KENYA_IZ);
        assert.doesNotMatch(t, /Nairobi/);
      }
    } finally {
      mock.timers.setTime(SIMDI.getTime());
    }
    const admins = await o.db.select({ email: s.users.email }).from(s.users).where(and(eq(s.users.role, "admin"), eq(s.users.active, true))).orderBy(s.users.id);
    assert.deepEqual(
      (await weeklyRecipients()).map((r) => r.email),
      admins.map((a) => a.email),
    );
  });

  test("(a) haftalık özet (PN09): Nairobi'nin ayrı özeti şubenin parasıyla; yalnız açık ekranların kaynakları, Türk lirası yok", async () => {
    const { buildForeignWeekly } = await import("../src/server/weekly/collect");
    const { renderWeekly } = await import("../src/server/notify/weekly-template");
    const { listBranches } = await import("../src/server/branches");
    const nairobi = (await listBranches()).find((b) => b.id === "nairobi")!;
    mock.timers.setTime(PAZARTESI.getTime());
    try {
      const { summary, allFailed } = await buildForeignWeekly(PAZARTESI, nairobi, { budgetMs: 60_000 });
      assert.equal(allFailed, false);
      assert.deepEqual(summary.failed, []);
      // Kaynaklar: kasa (madde ve ciro satırı) ve kontrol listeleri; öbür kaynakların maddesi yok
      for (const i of summary.items) assert.ok(["kasa", "kontrol"].includes(i.source), i.source);
      assert.equal(summary.lines.length, 1, JSON.stringify(summary.lines));
      assert.match(summary.lines[0].replace(/[\u00a0\u202f]/g, " "), /^Geçen hafta kasa cirosu 1\.555\.554 KES/);
      const e = renderWeekly(summary, { today: summary.week.day, sube: nairobi.name });
      assert.match(e.subject, /^Nairobi: Haftalık özet: /);
      for (const t of [JSON.stringify(summary), e.html, e.text, e.subject]) assert.doesNotMatch(t, /₺|\bTL\b/);
      assert.match(e.text, /KES/);
    } finally {
      mock.timers.setTime(SIMDI.getTime());
    }
  });

  test("(a) haftalık özet gönderimi (PN09): işletme geneli özetten sonra Nairobi'ninki yöneticilere, şubenin kaydıyla; haftada bir kez", async () => {
    const { runWeeklyStep, WEEKLY_BRANCH_LOG_PREFIX } = await import("../src/server/weekly/send");
    const { weekInfo, WEEKLY_HISTORY_KEY } = await import("../src/lib/weekly/core");
    const admins = (await o.db.select({ email: s.users.email }).from(s.users).where(and(eq(s.users.role, "admin"), eq(s.users.active, true))).orderBy(s.users.id)).map((a) => a.email);
    const week = weekInfo("2026-11-30");
    const eski = process.env.VERCEL_ENV;
    process.env.VERCEL_ENV = "production";
    mock.timers.setTime(PAZARTESI.getTime());
    try {
      const bas = o.giden.length;
      const r = await runWeeklyStep(PAZARTESI, { deadlineAt: Date.now() + 52_000 });
      assert.equal(r.status, "sent", JSON.stringify(r));
      const giden = o.giden.slice(bas);
      assert.equal(giden.length, 2, giden.map((g) => g.subject).join(" | "));
      const [firma, sube] = giden;
      assert.match(firma.subject, /^Haftalık özet: /);
      for (const t of [firma.subject, firma.html, firma.text]) {
        assert.doesNotMatch(t, KENYA_IZ);
        assert.doesNotMatch(t, /Nairobi|KES/);
      }
      assert.match(sube.subject, /^Nairobi: Haftalık özet: /);
      assert.deepEqual(sube.to, admins);
      for (const t of [sube.subject, sube.html, sube.text]) assert.doesNotMatch(t, /₺|\bTL\b/);
      assert.match(sube.text, /KES/);
      // Aynı yöneticiler: işletme geneli özet kafelerin markasıyla, mağazanınki markasız
      markasiz(sube);
      assert.match(firma.from, /^L'Affogato/);
      assert.match(firma.html, /logo-wordmark/);
      const [kayit] = await o.db.select().from(s.notificationLog).where(eq(s.notificationLog.key, `${WEEKLY_BRANCH_LOG_PREFIX}${week.id}:nairobi`));
      assert.equal(kayit?.ok, true);
      assert.equal(kayit?.branchId, "nairobi");
      const [gecmis] = await o.db.select().from(s.integrationState).where(eq(s.integrationState.key, `${WEEKLY_HISTORY_KEY}:nairobi`));
      assert.ok((gecmis?.value as { weeks: Record<string, unknown> }).weeks[week.id]);
      // İkinci koşu (aynı hafta): ikisi de gitti, yeni e-posta yok
      const iki = o.giden.length;
      await runWeeklyStep(PAZARTESI, { deadlineAt: Date.now() + 52_000 });
      assert.equal(o.giden.length, iki);
    } finally {
      mock.timers.setTime(SIMDI.getTime());
      if (eski === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = eski;
    }
  });

  test("(a) Nairobi'nin haftalık özeti gidemezse sabah işinin adımı şubenin adıyla söyler; işletme geneli özet yine gider", async () => {
    const { runWeeklyStep } = await import("../src/server/weekly/send");
    const { weeklyStep } = await import("../src/lib/weekly/core");
    const gun = new Date("2026-12-07T08:10:00+03:00");
    const eski = process.env.VERCEL_ENV;
    const gercek = globalThis.fetch;
    process.env.VERCEL_ENV = "production";
    mock.timers.setTime(gun.getTime());
    globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) =>
      String(init?.body ?? "").includes('"subject":"Nairobi: ') ? Response.json({ name: "validation_error", message: "Invalid `to` field." }, { status: 422 }) : gercek(u, init)) as typeof fetch;
    try {
      const r = await runWeeklyStep(gun, { deadlineAt: Date.now() + 52_000 });
      assert.equal(r.status, "sent", JSON.stringify(r));
      assert.deepEqual(r.subeler?.map((x) => [x.ad, x.sonuc.status]), [["Nairobi", "retry"]]);
      assert.match(weeklyStep(r)?.error ?? "", /^Nairobi: .+; salı sabahı yeniden denenecek$/);
      // Ertesi gün şube de gider: adım yazılmaz
      globalThis.fetch = gercek;
      const sali = new Date("2026-12-08T08:10:00+03:00");
      mock.timers.setTime(sali.getTime());
      const iki = await runWeeklyStep(sali, { deadlineAt: Date.now() + 52_000 });
      assert.deepEqual([iki.status, iki.subeler?.map((x) => x.sonuc.status), weeklyStep(iki)], ["skip", ["sent"], undefined]);
    } finally {
      globalThis.fetch = gercek;
      mock.timers.setTime(SIMDI.getTime());
      if (eski === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = eski;
    }
  });

  test("(a) PN09-eksik haftalık: Nairobi'nin haftalık özeti sabah e-postasının bildirdiği kontrol listesini yinelemez; şubenin kendi özeti varsa şube ekli anahtara bakar", async () => {
    const { buildForeignWeekly, buildWeekly } = await import("../src/server/weekly/collect");
    const { loadForeignDigestExtras } = await import("../src/server/notify/digest-extras");
    const { listBranches } = await import("../src/server/branches");
    const nairobi = (await listBranches()).find((b) => b.id === "nairobi")!;
    // Nairobi'nin yalnız salı günleri açılan listesi: geçen haftada tek günü var (24 Kasım, kasa raporu olan gün) ve yapılmadı
    const GUN = o.seed.d1;
    const eski = new Date("2026-11-01T09:00:00+03:00");
    const [liste] = await o.db
      .insert(s.checklistTemplates)
      .values({ name: "Açılış (haftalık denemesi)", branchId: "nairobi", schedule: "daily", opensAt: "08:00", dueAt: "11:00", weekdays: [2], activeFrom: eski, sortOrder: 950 })
      .returning({ id: s.checklistTemplates.id });
    await o.db.insert(s.checklistItems).values({ templateId: liste.id, label: "Kasa açıldı", type: "check", createdAt: eski });
    const bildirilen: string[] = [];
    const bildir = async (key: string) => {
      bildirilen.push(key);
      await o.db.insert(s.notificationLog).values({ key, subject: "Sabah özeti", recipients: "deneme@ornek.com", ok: true, sentAt: PAZARTESI });
    };
    const unut = async () => {
      if (bildirilen.length) await o.db.delete(s.notificationLog).where(inArray(s.notificationLog.key, bildirilen.splice(0)));
    };
    const kontrolMaddesi = async () => {
      mock.timers.setTime(PAZARTESI.getTime());
      try {
        return (await buildForeignWeekly(PAZARTESI, nairobi, { budgetMs: 60_000 })).summary.items.find((i) => i.source === "kontrol") ?? null;
      } finally {
        mock.timers.setTime(SIMDI.getTime());
      }
    };
    try {
      // Sabah e-postasının anahtarı: Nairobi'nin e-postası dünkü listeyi şube ekli anahtarla bildirir (bugün 25 Kasım)
      const sabah = await loadForeignDigestExtras(BUGUN, nairobi);
      assert.deepEqual(sabah.logKeys, [`kontrol:${GUN}:nairobi`]);

      // (1) Nairobi'ye bağlı adres yok: şubenin listesini firmaya giden e-posta taşır, anahtarı eksiz (ana daldaki gibi)
      const firmayla = await kontrolMaddesi();
      assert.ok(firmayla, "Nairobi'nin haftalık özetinde kontrol maddesi yok");
      assert.match(firmayla.title, /^Geçen hafta 1 /);
      assert.deepEqual(firmayla.newsKeys, [`kontrol:${GUN}`]);
      await bildir(`kontrol:${GUN}`);
      assert.equal(await kontrolMaddesi(), null, "firmaya giden e-postanın bugün bildirdiği liste haftalıkta yinelendi");
      await unut();

      // (2) Nairobi'ye bağlı adres var: olguyu şubenin kendi sabah özeti bildirir, haftalık onun anahtarına bakar
      await o.db.insert(s.notificationRecipients).values({ email: "haftalik-nairobi@ornek.com", name: "Haftalık denemesi", branchIds: ["nairobi"] });
      const kendi = await kontrolMaddesi();
      assert.deepEqual(kendi?.newsKeys, sabah.logKeys);
      // Firmaya giden e-posta gitti, Nairobi'ninki düştü: yalnız eksiz anahtar yazılı, madde haftalıkta kalır
      await bildir(`kontrol:${GUN}`);
      assert.ok(await kontrolMaddesi(), "Nairobi'nin e-postası gitmeden madde düştü");
      // Nairobi'nin e-postası gitti (yalnız şube ekli anahtar yeter): madde düşer
      await unut();
      await bildir(sabah.logKeys[0]);
      assert.equal(await kontrolMaddesi(), null, "Nairobi'nin sabah e-postasının bugün bildirdiği liste haftalıkta yinelendi");
      await unut();

      // (3) Nairobi'ye bağlı tek adres müdür hesabının: sabah e-postası o adrese gitmez (Nairobi'nin e-postası hiç gitmez),
      // listeyi firmaya giden e-posta eksiz anahtarla bildirir; haftalık da eksiz anahtara bakar
      await o.db.delete(s.notificationRecipients).where(eq(s.notificationRecipients.email, "haftalik-nairobi@ornek.com"));
      await o.db.insert(s.notificationRecipients).values({ email: "haftalik-mudur@ornek.com", name: "Haftalık denemesi", branchIds: ["nairobi"] });
      const [mudur] = await o.db
        .insert(s.users)
        .values({ name: "Haftalık Müdürü", email: "haftalik-mudur@ornek.com", role: "manager", branchId: "nairobi", passwordHash: "x" })
        .returning({ id: s.users.id });
      try {
        assert.deepEqual((await kontrolMaddesi())?.newsKeys, [`kontrol:${GUN}`]);
        await bildir(`kontrol:${GUN}`);
        assert.equal(await kontrolMaddesi(), null, "gidecek adresi olmayan Nairobi'nin listesi haftalıkta yinelendi");
      } finally {
        await o.db.delete(s.notificationRecipients).where(eq(s.notificationRecipients.email, "haftalik-mudur@ornek.com"));
        await o.db.delete(s.users).where(eq(s.users.id, mudur.id));
      }

      // İşletme geneli haftalık eksiz anahtarla kalır
      mock.timers.setTime(PAZARTESI.getTime());
      try {
        const firma = (await buildWeekly(PAZARTESI, { budgetMs: 60_000 })).summary.items.find((i) => i.source === "kontrol");
        assert.ok(firma?.newsKeys?.length, "işletme geneli özetin kontrol maddesi yok");
        for (const k of firma.newsKeys) assert.match(k, /^kontrol:\d{4}-\d{2}-\d{2}$/);
      } finally {
        mock.timers.setTime(SIMDI.getTime());
      }
    } finally {
      await unut();
      await o.db.delete(s.notificationRecipients).where(eq(s.notificationRecipients.email, "haftalik-nairobi@ornek.com"));
      await o.db.delete(s.checklistTemplates).where(eq(s.checklistTemplates.id, liste.id));
    }
  });

  // ---------------------------------------------------------------- (a) Sabah özeti (gönderir: en sonda)

  const atlanan = () => o.db.select().from(s.notificationLog).where(like(s.notificationLog.key, "para-atlandi:%")).orderBy(s.notificationLog.id);
  const TL_IZI = /₺|\bTL\b/;

  test("(a) sabah özeti: adreslerin hepsi Nairobi'ye bağlıyken Türk lirası haberine adres yok denir ('adres yok' denmez); önizleme Nairobi'nin e-postası", async () => {
    await o.db.insert(s.notificationRecipients).values({ email: "yalniz-nairobi@ornek.com", name: "Yalnız Nairobi", branchIds: ["nairobi"] });
    const oncekiler = await o.db.update(s.notificationRecipients).set({ active: false }).where(eq(s.notificationRecipients.active, true)).returning({ id: s.notificationRecipients.id, email: s.notificationRecipients.email });
    await o.db.update(s.notificationRecipients).set({ active: true }).where(eq(s.notificationRecipients.email, "yalniz-nairobi@ornek.com"));
    try {
      const { runReminderDigest, FOREIGN_ONLY_REASON } = await import("../src/server/notify/digest");
      const bas = o.giden.length;
      const r = await runReminderDigest("manual");
      // Nairobi'nin bugün haberi yok (kontrol listesi ve belge uyarısı yok): e-posta gitmez; Türk lirası haberinin adresi yok
      const { dailyOutcome, digestStep } = await import("../src/lib/job-health");
      const adim = digestStep(r);
      assert.deepEqual(r, { status: "skipped", reason: FOREIGN_ONLY_REASON, off: "norecipient", paraAtlandi: 1 });
      assert.equal(adim.code, "norecipient");
      assert.match(String(adim.error), /hepsi başka para birimli şubeye bağlı \(1 adres\); Türk lirası şubelerinin özeti gidecek adres yok$/);
      assert.doesNotMatch(String(adim.error), /adresi yok/);
      // Sabah işi de "kısmen": Türk lirası şubelerinin haberi kimseye gitmedi
      const tamam = { code: "ok" };
      assert.equal(dailyOutcome({ sync: { code: "today" }, reminders: tamam, karaoke: tamam, menu: tamam, sales: tamam, digest: adim }).status, "partial");
      assert.equal(o.giden.length, bas, "e-posta gitti");
      // Atlama günlüğü artık yazılmaz (PN09)
      assert.deepEqual(await atlanan(), []);
    } finally {
      // Yalnız bu testin kapattığı adresler yeniden açılır
      await o.db.update(s.notificationRecipients).set({ active: true }).where(inArray(s.notificationRecipients.id, oncekiler.map((x) => x.id)));
    }
    // Önizleme: Nairobi seçiliyken Nairobi'nin e-postası, şubenin parasıyla; haber yokken örnek kutuyla
    await girisYap(o, o.users.admin, "nairobi");
    const { previewDigest } = await import("../src/server/actions/reminders");
    const p = await previewDigest();
    assert.ok(p.ok, JSON.stringify(p));
    assert.match(p.data.subject, /^Nairobi: Sabah özeti: /);
    assert.equal(p.data.group, "Nairobi");
    assert.equal(p.data.sample, true);
    assert.match(p.data.html, /Örnek: dünkü kontrol listeleri/);
    assert.match(p.data.html, /Yalnız Nairobi, şubenin parasıyla \(KES\)/);
    assert.doesNotMatch(`${p.data.subject}\n${p.data.html}`, TL_IZI);
    assert.doesNotMatch(p.data.html, KENYA_IZ);
    // Tümü'nün önizlemesinde Nairobi'nin alımı yok
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    const tumu = await previewDigest();
    assert.ok(tumu.ok);
    assert.doesNotMatch(JSON.stringify(tumu), KENYA_IZ);
    assert.doesNotMatch(JSON.stringify(tumu), /Nairobi/);
  });

  test("(a) sabah özeti: Nairobi'ye bağlı alıcılar Nairobi'nin e-postasını alır (₺ yok); [tuzla, nairobi] Tuzla'nınkini de; Türk lirası e-postalarında Nairobi yok; ikinci koşu yinelemez", async () => {
    await o.db.insert(s.notificationRecipients).values({ email: "tuzla-nairobi@ornek.com", name: "Tuzla ve Nairobi", branchIds: ["tuzla", "nairobi"] });
    // Nairobi'nin haberi: personel belgesi 30 gün içinde bitiyor (para dışı; kişinin adı şube adını taşımaz)
    const [kisi] = await o.db.insert(s.staff).values({ name: "Wanjiru Kamau", netSalary: 1, branchId: "nairobi", startMonth: o.seed.month }).returning({ id: s.staff.id });
    await o.db.insert(s.staffDocuments).values({ staffId: kisi.id, kind: "hijyen", validUntil: "2026-12-05" });
    const { runReminderDigest } = await import("../src/server/notify/digest");
    const bas = o.giden.length;
    const r = await runReminderDigest("manual");
    assert.equal(r.status, "sent", JSON.stringify(r));
    assert.equal((r as { paraAtlandi?: number }).paraAtlandi, undefined);
    assert.equal((r as { partialError?: string }).partialError, undefined);
    const giden = o.giden.slice(bas);
    const aldigi = (e: string) => giden.filter((g) => g.to.includes(e));
    // Firmaya giden e-posta yalnız şubesi yazılmamış adrese. Şubeleri açıkça yazılmış [tuzla, marina] adresi yurt dışı kasa varken
    // "Türk lirası şubeleri" grubunda (şubelerle sınırlı yönetici işinin tek bilinçli değişikliği; docs/BILDIRIMLER.md): işletme
    // geneli kayıtları alır, Nairobi'nin personel belgesini almaz. Yurt dışı kasa yokken ikisi yine tek e-posta (para-altin-db)
    assert.equal(aldigi("isletme@ornek.com").length, 1);
    assert.deepEqual([...aldigi("isletme@ornek.com")[0].to], ["isletme@ornek.com"]);
    assert.equal(aldigi("iki-sube@ornek.com").length, 1);
    assert.deepEqual([...aldigi("iki-sube@ornek.com")[0].to], ["iki-sube@ornek.com"]);
    assert.match(aldigi("iki-sube@ornek.com")[0].text, /yurt dışı şubelerin kayıtları burada yok/);
    assert.doesNotMatch(aldigi("iki-sube@ornek.com")[0].text, /Wanjiru Kamau/);
    // Tuzla'nın grubu: Tuzla'ya bağlı adresler (tohumun Tuzla alıcısı dahil) ve [tuzla, nairobi] birlikte; yalnız
    // Nairobi'ye bağlı adres ve firmaya giden adresler yok
    const tuzla = aldigi("yalniz-tuzla@ornek.com");
    assert.equal(tuzla.length, 1);
    const tuzlaGrubu = [...tuzla[0].to];
    assert.ok(tuzlaGrubu.includes("tuzla-nairobi@ornek.com") && tuzlaGrubu.includes("yalniz-tuzla@ornek.com"), tuzlaGrubu.join(", "));
    for (const yok of ["yalniz-nairobi@ornek.com", "iki-sube@ornek.com", "isletme@ornek.com"]) assert.ok(!tuzlaGrubu.includes(yok), `${yok}: ${tuzlaGrubu.join(", ")}`);
    assert.match(tuzla[0].subject, /^Tuzla: /);
    // Firmaya giden e-posta Nairobi'nin para dışı kalemini (personel belgesi; tutar yok) PN09'dan önceki gibi taşır: ek
    // kutular "Tümü" kapsamıyla okunur. Tuzla'nın e-postası Tuzla'nın kapsamıyla okunur, taşımaz. Kapsamı daraltmak
    // Türkiye çıktısını değiştirir (PARA-BICIMI › PN09, KALANLAR)
    assert.match(aldigi("isletme@ornek.com")[0].text, /Wanjiru Kamau/);
    assert.doesNotMatch(tuzla[0].text, /Wanjiru Kamau/);
    // Nairobi'nin grubu: Nairobi'ye açıkça bağlı adresler; şubenin parasıyla, yalnız açık bölümler
    const nairobi = giden.filter((g) => g.subject.startsWith("Nairobi: "));
    assert.equal(nairobi.length, 1, giden.map((g) => g.subject).join(" | "));
    assert.deepEqual([...nairobi[0].to].sort(), ["tuzla-nairobi@ornek.com", "yalniz-nairobi@ornek.com"]);
    assert.match(nairobi[0].subject, /^Nairobi: Morning summary: 1 staff document expires within 30 days$/);
    assert.match(nairobi[0].text, /Nairobi only, in the branch’s own currency \(KES\)/);
    assert.match(nairobi[0].text, /Wanjiru Kamau/);
    assert.doesNotMatch(`${nairobi[0].subject}\n${nairobi[0].html}\n${nairobi[0].text}`, TL_IZI);
    assert.doesNotMatch(nairobi[0].text, /Paraşüt|\/panel\/(hatirlaticilar|faturalar|urunler|hammaddeler|ayarlar|onaylar|komisyonlar)/);
    assert.equal(aldigi("kapali-sube@ornek.com").length, 0);
    // İki şubeye bağlı adres (tuzla-nairobi) iki ayrı e-posta alır: her biri anlattığı şubenin markasıyla
    markasiz(nairobi[0]);
    for (const g of [tuzla[0], aldigi("isletme@ornek.com")[0]]) {
      assert.match(g.from, /^L'Affogato/, g.subject);
      assert.match(g.html, /logo-wordmark/, g.subject);
    }
    // Yalnız Nairobi'ye bağlı adres yalnız Nairobi'nin e-postasını alır; öteki e-postalar (firma, Tuzla, tohumun öteki
    // şube grupları) Türk lirası gruplarıdır
    assert.equal(aldigi("yalniz-nairobi@ornek.com").length, 1);
    assert.ok(giden.length >= 3, giden.map((g) => g.subject).join(" | "));
    for (const g of giden.filter((x) => x !== nairobi[0])) {
      assert.doesNotMatch(`${g.subject}\n${g.html}\n${g.text}`, KENYA_IZ);
      assert.doesNotMatch(`${g.subject}\n${g.text}`, /Nairobi|KES/);
    }
    // Nairobi'nin e-postası şubenin kaydı değil (gönderim günlüğü içerik anahtarlarıyla); atlama günlüğü yok
    assert.deepEqual(await atlanan(), []);
    // İkinci koşu (aynı gün): belge uyarısı bildirildi, Nairobi'ye yeni e-posta yok
    const iki = o.giden.length;
    await runReminderDigest("manual");
    assert.equal(o.giden.slice(iki).filter((g) => g.subject.startsWith("Nairobi: ")).length, 0);
  });

  test("(a) Hatırlatıcılar'daki satırın notu: Nairobi'ye bağlı adreste ayrı özetin gittiği yazılır, öteki adreslerde not yok", async () => {
    const { foreignBranchNote } = await import("../src/lib/notify-recipients");
    const { toplamaSubeleri, yabanciKasalar } = await import("../src/lib/branches");
    const { listBranches } = await import("../src/server/branches");
    const b = await listBranches();
    const not = (ids: string[]) => foreignBranchNote(ids, toplamaSubeleri(b), yabanciKasalar(b));
    assert.equal(not(["nairobi"]), "Nairobi (KES) için ayrı sabah özeti gider: şubenin parasıyla, yalnız o para biriminde açık bölümlerle");
    assert.match(not(["tuzla", "nairobi"])!, /Öteki şubelerin e-postası da gider$/);
    assert.equal(not([]), null);
    assert.equal(not(["tuzla", "marina"]), null);
  });
  // ---------------------------------------------------------------- (a) PN09-eksik: yabancı özetin üç küçük eksiği

  /** Etkin adresleri yalnız verilenler yapar; `geri` önceki etkinleri yeniden açar */
  async function yalnizEtkin(emails: string[]): Promise<{ geri: () => Promise<void> }> {
    const oncekiler = await o.db.update(s.notificationRecipients).set({ active: false }).where(eq(s.notificationRecipients.active, true)).returning({ id: s.notificationRecipients.id });
    await o.db.update(s.notificationRecipients).set({ active: true }).where(inArray(s.notificationRecipients.email, emails));
    return {
      geri: async () => {
        await o.db.update(s.notificationRecipients).set({ active: false }).where(inArray(s.notificationRecipients.email, emails));
        await o.db.update(s.notificationRecipients).set({ active: true }).where(inArray(s.notificationRecipients.id, oncekiler.map((x) => x.id)));
      },
    };
  }
  /** Nairobi'nin personel belgesi (30 gün içinde bitiyor): para dışı haber; anahtarı `belge:<id>:<bitiş>:30` */
  async function nairobiBelgesi(ad: string): Promise<string> {
    const [kisi] = await o.db.insert(s.staff).values({ name: ad, netSalary: 1, branchId: "nairobi", startMonth: o.seed.month }).returning({ id: s.staff.id });
    const [belge] = await o.db.insert(s.staffDocuments).values({ staffId: kisi.id, kind: "hijyen", validUntil: "2026-12-10" }).returning({ id: s.staffDocuments.id });
    return `belge:${belge.id}:2026-12-10:30`;
  }

  test("(a) PN09-eksik (1): adreslerin hepsi Nairobi'ye bağlıyken Nairobi'nin kendi belge uyarısı 'Türk lirası özetine adres yok' doğurmaz", async () => {
    const { runReminderDigest } = await import("../src/server/notify/digest");
    const { digestStep } = await import("../src/lib/job-health");
    const e = await yalnizEtkin(["yalniz-nairobi@ornek.com"]);
    // Bekleyen personel istekleri her sabah Türk lirası haberidir (karar verilene dek): bu test için karara bağlanmış sayılır
    const bekleyen = await o.db.update(s.staffRequests).set({ status: "withdrawn" }).where(eq(s.staffRequests.status, "pending")).returning({ id: s.staffRequests.id });
    try {
      // Önceki gönderimler Türk lirası haberini bildirdi: Nairobi'nin de haberi yokken gidecek bir şey yok
      const bos = await runReminderDigest("manual");
      assert.equal(bos.status, "skipped", JSON.stringify(bos));
      assert.equal((bos as { paraAtlandi?: number }).paraAtlandi, undefined, JSON.stringify(bos));
      // Yalnız Nairobi'nin kendi belgesi: Nairobi'nin e-postası gider, Türk lirası haberine adres yok denmez
      const anahtar = await nairobiBelgesi("Achieng Otieno");
      const bas = o.giden.length;
      const r = await runReminderDigest("manual");
      assert.equal(r.status, "sent", JSON.stringify(r));
      assert.equal((r as { paraAtlandi?: number }).paraAtlandi, undefined, "Nairobi'nin kendi uyarısı Türk lirası özetine sayıldı");
      assert.deepEqual(digestStep(r), { code: "sent" });
      const giden = o.giden.slice(bas);
      assert.equal(giden.length, 1, giden.map((g) => g.subject).join(" | "));
      assert.match(giden[0].subject, /^Nairobi: /);
      assert.match(giden[0].text, /Achieng Otieno/);
      // Nairobi'nin günlük anahtarı şube ekli; firmaya giden e-postanınki (eksiz) yazılmadı: firmanın e-postası onu taşıyabilir
      const log = await o.db.select({ key: s.notificationLog.key }).from(s.notificationLog).where(like(s.notificationLog.key, `${anahtar}%`));
      assert.deepEqual(log.map((x) => x.key), [`${anahtar}:nairobi`]);

      // Karşı durum (MANTIKSIZLAR'daki PN16 kararı): Türk lirası şubesinin YALNIZ ek kutudan gelen gerçek haberi (Tuzla'nın
      // personel belgesi) kimseye gitmez; uyarı susmaz. Nairobi'nin haberi yokken e-posta da yok
      const { FOREIGN_ONLY_REASON } = await import("../src/server/notify/digest");
      const [tuzlali] = await o.db.insert(s.staff).values({ name: "Tuzla Belgeli", netSalary: 1, branchId: "tuzla", startMonth: o.seed.month }).returning({ id: s.staff.id });
      await o.db.insert(s.staffDocuments).values({ staffId: tuzlali.id, kind: "hijyen", validUntil: "2026-12-10" });
      const tuzlaBas = o.giden.length;
      const t1 = await runReminderDigest("manual");
      const adim1 = digestStep(t1);
      assert.deepEqual(t1, { status: "skipped", reason: FOREIGN_ONLY_REASON, off: "norecipient", paraAtlandi: 1 });
      assert.equal(adim1.code, "norecipient");
      assert.equal(o.giden.length, tuzlaBas, "e-posta gitti");
      // Aynı koşuda Nairobi'nin de yeni belgesi: Nairobi'nin e-postası gider (Tuzla'nın belgesi içinde yok), kutudan
      // Nairobi'nin kaydı çıkınca Tuzla'nınki kalır, uyarı sürer
      await nairobiBelgesi("Kiptoo Langat");
      const t2 = await runReminderDigest("manual");
      assert.equal(t2.status, "sent", JSON.stringify(t2));
      assert.equal((t2 as { paraAtlandi?: number }).paraAtlandi, 1, "Tuzla'nın haberine adres yok uyarısı sustu");
      assert.equal(digestStep(t2).code, "norecipient");
      const karisik = o.giden.slice(tuzlaBas);
      assert.equal(karisik.length, 1, karisik.map((g) => g.subject).join(" | "));
      assert.match(karisik[0].text, /Kiptoo Langat/);
      assert.doesNotMatch(karisik[0].text, /Tuzla Belgeli/);
    } finally {
      await e.geri();
      if (bekleyen.length) await o.db.update(s.staffRequests).set({ status: "pending" }).where(inArray(s.staffRequests.id, bekleyen.map((x) => x.id)));
    }
  });

  test("(a) PN09-eksik (2): Nairobi'nin e-postası düşünce firmaya giden e-posta belgeyi ertesi gönderimde yinelemez; Nairobi'ye yeniden dener", async () => {
    const { runReminderDigest } = await import("../src/server/notify/digest");
    // Bir önceki testin belgesi firmaya henüz gitmedi: bu koşu onu da bildirir, sonraki koşuların tabanı temiz olsun
    await runReminderDigest("manual");
    const anahtar = await nairobiBelgesi("Njeri Mwangi");
    const gercek = globalThis.fetch;
    // Nairobi'nin e-postası Resend'de reddedilir (kesin hata); öbürleri yakalanır
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const u = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (u.startsWith("https://api.resend.com/") && String(JSON.parse(String(init?.body)).subject).startsWith("Nairobi: ")) {
        return new Response(JSON.stringify({ message: "deneme reddi" }), { status: 422, headers: { "Content-Type": "application/json" } });
      }
      return gercek(input, init);
    }) as typeof fetch;
    const bas = o.giden.length;
    let r;
    try {
      r = await runReminderDigest("manual");
    } finally {
      globalThis.fetch = gercek;
    }
    assert.equal(r.status, "sent", JSON.stringify(r));
    assert.match(String((r as { partialError?: string }).partialError), /^Nairobi: /);
    const ilk = o.giden.slice(bas);
    const firma = ilk.filter((g) => g.to.includes("isletme@ornek.com"));
    assert.equal(firma.length, 1);
    assert.match(firma[0].text, /Njeri Mwangi/);
    // Firmaya giden e-postanın anahtarı yazıldı (Nairobi'nin düşmesi onu bekletmez); Nairobi'ninki yazılmadı
    const yazilan = async () => (await o.db.select({ key: s.notificationLog.key }).from(s.notificationLog).where(like(s.notificationLog.key, `${anahtar}%`))).map((x) => x.key).sort();
    assert.deepEqual(await yazilan(), [anahtar]);
    // Yeniden gönderim (ertesi sabah gibi): firmaya giden e-posta belgeyi yinelemez (bekleyen istekler yüzünden yine gider:
    // onlar karar verilene dek her sabah); Nairobi'ye gider
    const iki = o.giden.length;
    const r2 = await runReminderDigest("manual");
    assert.equal(r2.status, "sent", JSON.stringify(r2));
    const ikinci = o.giden.slice(iki);
    const nairobi2 = ikinci.filter((g) => g.subject.startsWith("Nairobi: "));
    assert.equal(nairobi2.length, 1, ikinci.map((g) => g.subject).join(" | "));
    assert.match(nairobi2[0].text, /Njeri Mwangi/);
    for (const g of ikinci.filter((x) => x !== nairobi2[0])) assert.doesNotMatch(g.text, /Njeri Mwangi/, `${g.subject}: belge yinelendi`);
    assert.deepEqual(await yazilan(), [anahtar, `${anahtar}:nairobi`]);
    // Üçüncü koşu: ikisi de bildirildi, Nairobi'ye yeni e-posta yok, belge hiçbir e-postada yok
    const uc = o.giden.length;
    await runReminderDigest("manual");
    const ucuncu = o.giden.slice(uc);
    assert.equal(ucuncu.filter((g) => g.subject.startsWith("Nairobi: ")).length, 0);
    for (const g of ucuncu) assert.doesNotMatch(g.text, /Njeri Mwangi/);
  });

  test("(a) PN09-eksik (3): şubesi Nairobi olan eski ödeme kalemi hiçbir e-postaya girmez; Günlük işler ve önizleme bunu söyler", async () => {
    // Bugün böyle kalem açılamaz (Ödemeler Nairobi'de kapalı): eski kayıt doğrudan yazılır
    await o.db.insert(s.reminders).values({ title: "Eski kira", kind: "kira", amount: 777777, dueDate: BUGUN, anchorDate: BUGUN, remindDaysBefore: 3, branchId: "nairobi" });
    const NOT = /^1 ödeme kalemi hiçbir e-postaya girmiyor: şubesi başka para birimiyle çalışıyor \(Nairobi \(KES\)\), Ödemeler orada kapalı, Türk lirası özetine de katılmaz$/;
    // Önizleme: Tümü'de (firmaya giden e-posta) satır yok, not var; Nairobi seçiliyken de not var
    const { previewDigest } = await import("../src/server/actions/reminders");
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    const tumu = await previewDigest();
    assert.ok(tumu.ok, JSON.stringify(tumu));
    assert.match(String(tumu.data.epostasiz), NOT);
    assert.doesNotMatch(tumu.data.html, KENYA_IZ);
    assert.doesNotMatch(tumu.data.html, /Eski kira/);
    await girisYap(o, o.users.admin, "nairobi");
    const nairobi = await previewDigest();
    assert.ok(nairobi.ok, JSON.stringify(nairobi));
    assert.match(String(nairobi.data.epostasiz), NOT);
    assert.doesNotMatch(nairobi.data.html, /Eski kira/);
    // Tuzla seçiliyken (Tuzla'nın e-postası) not yok: kalem o e-postanın konusu değil
    await girisYap(o, o.users.admin, "tuzla");
    const tuzla = await previewDigest();
    assert.ok(tuzla.ok, JSON.stringify(tuzla));
    assert.equal(tuzla.data.epostasiz, undefined);
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    // Gönderim: kalem hiçbir e-postada yok; sonuç notu taşır, Günlük işler bilgi notu olarak yazar (iş "tamam" kalır)
    const { runReminderDigest } = await import("../src/server/notify/digest");
    const { dailyOutcome, digestStep } = await import("../src/lib/job-health");
    const bas = o.giden.length;
    const r = await runReminderDigest("manual");
    assert.match(String((r as { epostasiz?: string }).epostasiz), NOT);
    for (const g of o.giden.slice(bas)) assert.doesNotMatch(`${g.subject}\n${g.text}`, /Eski kira|777/);
    const adim = digestStep(r);
    assert.match(String(adim.note), NOT);
    const tamam = { code: "ok" };
    const sonuc = dailyOutcome({ sync: { code: "today" }, reminders: tamam, karaoke: tamam, menu: tamam, sales: tamam, digest: adim });
    assert.equal(sonuc.status, "ok");
    assert.match(sonuc.message ?? "", /hiçbir e-postaya girmiyor/);
  });
});
