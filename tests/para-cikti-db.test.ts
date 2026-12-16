// Ekran dışı çıktılar ve para birimi (P6; plan: AsilPOS deposunun docs/09-KENYA-PERAKENDE.md §5.1; docs/SUBE.md › Tümü ve
// para birimi › Ekran dışı çıktılar; docs/BILDIRIMLER.md › Başka para birimli şubenin alıcısı). Türkiye altınının
// veritabanı (tests/helpers/para-altin-db.ts) ve "Kenya şubesi var, verisi var" eki (Nairobi, KES; işaretli tutar 777.777):
//
// (a) Sabah özetinin alıcıları: yalnız Nairobi'ye bağlı alıcı e-posta almaz ama bildirim günlüğüne yazılır (ikinci koşuda
//     yinelenmez), [tuzla, nairobi] alıcısı Tuzla'nın e-postasını alır ve Nairobi payı günlüğe düşer, [tuzla, marina] ve
//     işletme geneli alıcı firmaya giden e-postada kalır; adreslerin hepsi Nairobi'ye bağlıyken "adres yok" denmez.
//     Önizleme aynı kural. Haftalık özet işletme genelidir: Nairobi'nin adı ve tutarı yok, alıcıları yöneticiler.
// (b) Nairobi kapsamında (seçili ya da adıyla sorulan) MCP, asistan, işlem kartı, dışa aktarım ve muhasebe paketi kapalı
//     metni verir: hiçbir tutar, "₺" ve "TL" yok. "Tümü"de Nairobi'nin tutarı yok.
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
      ["ay_ozeti", { ay }],
      ["urun_karliligi", { ay }],
      ["zam_etkisi", {}],
      ["tedarikci_ozeti", {}],
      ["odemeler", { nakitPlani: true }],
      ["kasa_raporlari", { baslangic: `${ay}-01`, bitis: BUGUN }],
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
    ["gunluk_satislar", { baslangic: "2026-11-23", bitis: "2026-11-24" }],
    ["asilpos_durumu", {}],
    ["stok_durumu", {}],
    ["stok_donemi", {}],
    ["stok_hareketleri", {}],
    ["parasut_bekleyenler", {}],
    ["ay_ozeti", {}],
    ["kasa_raporlari", { baslangic: "2026-11-01", bitis: BUGUN }],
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
      ["gunluk_satislar", { baslangic: "2026-11-23", bitis: "2026-11-24", sube: "nairobi" }],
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
    const k = { id: o.users.admin, name: "Yönetici", role: "admin", active: true, sessionVersion: 1, branchId: null, branchActive: null } as const;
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
      ["gelir_gider", {}],
      ["receteler", { urun: "Latte" }],
      ["kacak_kayip", {}],
      ["zayi", {}],
      ["hatirlaticilar", {}],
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

  test("(e) zil: Nairobi seçiliyken kasa satırı şilinle, maliyet modelinin satırı ve kapalı ekrana (Onaylar) satır yok; Tümü'de istek satırı şilinle", async () => {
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
      // İstek satırı Onaylar'a gider: Onaylar yabancı şubede kapalı, satır süzgeçle düşer
      assert.equal(istekSatiri(nairobi), undefined, "Onaylar kapalı");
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
        assert.match(t, /777\.777 KES/, g.subject);
        assert.doesNotMatch(t, /\d,\d+ KES/, `${g.subject}: şilinde kesir yok`);
      }
      assert.match(giden[0].subject, /Nairobi/);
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

  test("(b) işlem kartları: Nairobi'de tutar taşıyan kart açılmaz ve hiçbir tutar yazmaz; Tümü'de şube sorusu Nairobi'yi saymaz", async () => {
    const [urun] = await o.db.select({ name: s.products.name, size: s.products.size }).from(s.products).orderBy(s.products.id).limit(1);
    const [ham] = await o.db.select({ name: s.ingredients.name }).from(s.ingredients).where(eq(s.ingredients.active, true)).orderBy(s.ingredients.id).limit(1);
    const kartlar: [string, Record<string, unknown>][] = [
      ["urun_fiyati_degistir", { urun: urun.name, boy: urun.size, yeniFiyat: 123.5 }],
      ["kasadan_cikan_ekle", { tur: "harcama", tutar: 250, yer: "Market", belge: "fis", harcamalaraYaz: false }],
      ["harcama_ekle", { kategori: "Temizlik", tutar: 480, tarih: o.seed.d1 }],
      ["hatirlatici_ekle", { baslik: "Kira", tur: "kira", tutar: 12_500, ilkTarih: "2026-12-01", tekrar: "monthly" }],
      ["hammadde_fiyati_degistir", { hammadde: ham.name, paketFiyati: 45.5 }],
      ["zayi_ikram_ekle", { tur: "zayi", urun: urun.name, boy: urun.size, miktar: 2, tarih: o.seed.d1 }],
      ["mal_girisi_ekle", { hammadde: ham.name, miktar: 3, tarih: o.seed.d1 }],
      ["fatura_odendi", { tedarikci: "Marina Süt AŞ", durum: "odendi", odemeSekli: "havale" }],
    ];
    for (const [op, input] of kartlar) {
      const r = await kart("nairobi", op, input);
      assert.ok("hata" in r, `${op}: Nairobi'de kart açıldı`);
      assert.match(r.hata, KAPALI, op);
      tutarsiz(r, op);
    }
    // Tümü'de şubeyi adıyla soran kart
    for (const [op, input] of [
      ["kasadan_cikan_ekle", { sube: "Nairobi", tur: "harcama", tutar: 250, yer: "Market", belge: "fis", harcamalaraYaz: false }],
      ["harcama_ekle", { sube: "Nairobi", kategori: "Temizlik", tutar: 480, tarih: o.seed.d1 }],
      ["mal_girisi_ekle", { sube: "Nairobi", hammadde: ham.name, miktar: 3, tarih: o.seed.d1 }],
    ] as const) {
      const r = await kart(ALL_BRANCHES, op, input);
      assert.ok("hata" in r && KAPALI.test(r.hata), `${op}: ${JSON.stringify(r)}`);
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

  test("(b) dışa aktarım ve muhasebe paketi: Nairobi 409 ve açıklama (tutar yok); Tümü dosyası 200", async () => {
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    const { GET: disa } = await import("../src/app/api/export/route");
    const { GET: paket } = await import("../src/app/api/muhasebe/paket/route");
    for (const [ne, get, yol] of [
      ["dışa aktarım", disa, "/api/export"],
      ["muhasebe paketi", paket, "/api/muhasebe/paket"],
    ] as const) {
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

  // ---------------------------------------------------------------- (a) Sabah özeti (gönderir: en sonda)

  const atlanan = () => o.db.select().from(s.notificationLog).where(like(s.notificationLog.key, "para-atlandi:%")).orderBy(s.notificationLog.id);
  const atlandiGecmisi = () => o.db.select().from(s.activityLog).where(like(s.activityLog.detail, "%başka para biriminde%"));

  test("(a) sabah özeti: adreslerin hepsi Nairobi'ye bağlıyken e-posta yok, 'adres yok' denmez, alıcı günlüğe yazılır; önizleme kapalı", async () => {
    await o.db.insert(s.notificationRecipients).values({ email: "yalniz-nairobi@ornek.com", name: "Yalnız Nairobi", branchIds: ["nairobi"] });
    const oncekiler = await o.db.update(s.notificationRecipients).set({ active: false }).where(eq(s.notificationRecipients.active, true)).returning({ id: s.notificationRecipients.id, email: s.notificationRecipients.email });
    await o.db.update(s.notificationRecipients).set({ active: true }).where(eq(s.notificationRecipients.email, "yalniz-nairobi@ornek.com"));
    try {
      const { runReminderDigest, FOREIGN_ONLY_REASON } = await import("../src/server/notify/digest");
      const bas = o.giden.length;
      const r = await runReminderDigest("manual");
      // Sabah işinin adımı da (Ayarlar › Günlük işler) "adres yok" demez, nedeni yazar
      const { digestStep } = await import("../src/lib/job-health");
      const adim = digestStep(r);
      assert.deepEqual(r, { status: "skipped", reason: FOREIGN_ONLY_REASON, off: "norecipient", paraAtlandi: 1 });
      assert.equal(adim.code, "norecipient");
      assert.match(String(adim.error), /şubeleri başka para biriminde; sabah özeti o şubeler için henüz verilmiyor \(1 adres bildirim günlüğünde\)$/);
      assert.doesNotMatch(String(adim.error), /adresi yok/);
      assert.equal(o.giden.length, bas, "e-posta gitti");
      const log = await atlanan();
      assert.deepEqual(
        log.map((l) => [l.key, l.recipients, l.ok, l.branchId, l.error]),
        [[`para-atlandi:${BUGUN}:yalniz-nairobi@ornek.com`, "yalniz-nairobi@ornek.com", false, "nairobi", "Atlandı: Nairobi (KES) başka para biriminde; sabah özeti o şube için henüz verilmiyor"]],
      );
      assert.equal((await atlandiGecmisi()).length, 1);
    } finally {
      // Yalnız bu testin kapattığı adresler yeniden açılır
      await o.db.update(s.notificationRecipients).set({ active: true }).where(inArray(s.notificationRecipients.id, oncekiler.map((x) => x.id)));
    }
    // Önizleme: Nairobi seçiliyken kapalı metin
    await girisYap(o, o.users.admin, "nairobi");
    const { previewDigest } = await import("../src/server/actions/reminders");
    const p = await previewDigest();
    assert.equal(p.ok, false);
    assert.match((p as { error: string }).error, KAPALI);
    // Tümü'nün önizlemesinde Nairobi'nin alımı yok
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    const tumu = await previewDigest();
    assert.ok(tumu.ok);
    assert.doesNotMatch(JSON.stringify(tumu), KENYA_IZ);
    assert.doesNotMatch(JSON.stringify(tumu), /Nairobi/);
  });

  test("(a) sabah özeti: [tuzla, nairobi] Tuzla'nın e-postasını alır, Nairobi payı günlüğe; [tuzla, marina] ve işletme geneli firmaya; ikinci koşu yinelemez", async () => {
    await o.db.insert(s.notificationRecipients).values({ email: "tuzla-nairobi@ornek.com", name: "Tuzla ve Nairobi", branchIds: ["tuzla", "nairobi"] });
    const { runReminderDigest } = await import("../src/server/notify/digest");
    const bas = o.giden.length;
    const r = await runReminderDigest("manual");
    assert.equal(r.status, "sent", JSON.stringify(r));
    assert.equal((r as { paraAtlandi?: number }).paraAtlandi, 2);
    const giden = o.giden.slice(bas);
    const aldigi = (e: string) => giden.filter((g) => g.to.includes(e));
    // Firmaya giden e-posta: işletme geneli ve [tuzla, marina] birlikte (bütün şubeler = ana para birimindeki kasalar)
    assert.equal(aldigi("isletme@ornek.com").length, 1);
    assert.deepEqual([...aldigi("isletme@ornek.com")[0].to].sort(), ["iki-sube@ornek.com", "isletme@ornek.com"]);
    // Tuzla'nın grubu: yalnız Tuzla ve [tuzla, nairobi] birlikte
    assert.equal(aldigi("tuzla-nairobi@ornek.com").length, 1);
    const tuzlaGrubu = aldigi("tuzla-nairobi@ornek.com")[0].to;
    assert.ok(tuzlaGrubu.includes("yalniz-tuzla@ornek.com") && !tuzlaGrubu.includes("yalniz-nairobi@ornek.com") && !tuzlaGrubu.includes("iki-sube@ornek.com"), tuzlaGrubu.join(", "));
    assert.match(aldigi("tuzla-nairobi@ornek.com")[0].subject, /^Tuzla: /);
    assert.equal(aldigi("yalniz-nairobi@ornek.com").length, 0);
    assert.equal(aldigi("kapali-sube@ornek.com").length, 0);
    for (const g of giden) {
      assert.doesNotMatch(`${g.subject}\n${g.html}\n${g.text}`, KENYA_IZ);
      assert.doesNotMatch(`${g.subject}\n${g.text}`, /Nairobi/);
    }
    // Günlük: yalnız Nairobi'nin alıcısı yinelenmedi; [tuzla, nairobi] alıcısı bir satır
    const log = await atlanan();
    assert.deepEqual(
      log.map((l) => [l.recipients, l.branchId, l.error]),
      [
        ["yalniz-nairobi@ornek.com", "nairobi", "Atlandı: Nairobi (KES) başka para biriminde; sabah özeti o şube için henüz verilmiyor"],
        ["tuzla-nairobi@ornek.com", "nairobi", "Atlandı: Nairobi (KES) başka para biriminde; sabah özeti o şube için henüz verilmiyor. Öteki şubelerin e-postası gider"],
      ],
    );
    assert.equal((await atlandiGecmisi()).length, 2);
    // İkinci koşu (aynı gün): günlük ve işlem geçmişi yinelenmez
    await runReminderDigest("manual");
    assert.equal((await atlanan()).length, 2);
    assert.equal((await atlandiGecmisi()).length, 2);
  });

  test("(a) Hatırlatıcılar'daki satırın notu: Nairobi'ye bağlı adreste neden gitmediği yazılır, öteki adreslerde not yok", async () => {
    const { foreignBranchNote } = await import("../src/lib/notify-recipients");
    const { toplamaSubeleri, yabanciKasalar } = await import("../src/lib/branches");
    const { listBranches } = await import("../src/server/branches");
    const b = await listBranches();
    const not = (ids: string[]) => foreignBranchNote(ids, toplamaSubeleri(b), yabanciKasalar(b));
    assert.equal(not(["nairobi"]), "Atlandı: Nairobi (KES) başka para biriminde; sabah özeti o şube için henüz verilmiyor");
    assert.match(not(["tuzla", "nairobi"])!, /Öteki şubelerin e-postası gider$/);
    assert.equal(not([]), null);
    assert.equal(not(["tuzla", "marina"]), null);
  });
});
