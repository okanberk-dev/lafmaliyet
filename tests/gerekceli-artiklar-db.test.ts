// Bilerek bırakılmış gösterim artıklarının kapanışı, gerçek Postgres'te (birim yarısı tests/gerekceli-artiklar.test.ts).
// Para altınının kurulumu (tests/helpers/para-altin-db.ts, "verili": Nairobi KES perakende, İngilizce) ve bir Türkiye
// mağazası (İzmir, Türkçe):
// - PN13 ve P3: Kaçak raporu, Zayi ve Tahmini stok'un yükleme iskeleti şubeyi bilmez: kafenin "TL olarak"ı, "Nasıl
//   çalışır?"u ve tipsiz sekmeler yok (sekmenin yerinde iskelet); Zayi'nin ve Tahmini stok'un Tuzla, Marina ve "Tümü"deki içeriği sekmeleriyle aynı;
// - KP-49: Nairobi'de Zayi'nin kapalı kartı İngilizce, İzmir'de bugünkü Türkçe kart; Tuzla, Marina ve "Tümü"de kapı açık;
// - P10c: toplu atamanın önizlemesinde Kenya şubesi hedef değil ve varsayılan olamaz; Kenya pasifken önizleme bugünkü gibi.
//
// GEREKCELI_ARTIK_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda
// kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/gerekceli-artiklar-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import type { ReactElement, ReactNode } from "react";

import { ALL_BRANCHES } from "../src/lib/branches";
import * as s from "../src/server/db/schema";
import { girisYap, KENYA, kur, type Ortam } from "./helpers/para-altin-db";
import { ciz, istemciKancalari, metin } from "./helpers/sunucu-cizimi";

const SERVER_URL = process.env.GEREKCELI_ARTIK_TEST_DATABASE_URL;
const DB_NAME = `lm_gerekceli_artik_${process.pid}`;

/** Türkiye'de mağaza (Türkçe): kafe ekranlarının kartı bugünkü gibi Türkçe */
const IZMIR = { id: "izmir", name: "İzmir", kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, sortOrder: 7, country: "TR", currency: "TRY", businessType: "perakende" as const, locale: "tr" as const, features: ["stok"] as string[] };

type Sayfa = (p: { searchParams: Promise<Record<string, string>> }) => unknown;
type Suspense = ReactElement<{ children: ReactNode; fallback: ReactNode }>;

describe("gerekçeli artıklar, veritabanında", { skip: !SERVER_URL && "GEREKCELI_ARTIK_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  const sayfa: Record<"kacak" | "zayi" | "tahmini", Sayfa> = {} as never;
  const kok = (p: Sayfa, sp: Record<string, string> = {}) => p({ searchParams: Promise.resolve(sp) }) as Suspense;
  /** Yükleme yeri: çevrilmiş sayfada (docs/DIL.md) dış kabuk dili okur, iskelet onun içindeki Suspense'te */
  const iskelet = async (p: Sayfa): Promise<ReactNode> => {
    const dis = kok(p);
    const icerik = (dis.props.children as { props: { children?: { type?: unknown; props?: { fallback?: ReactNode } } } } | undefined)?.props?.children;
    if (typeof icerik?.type !== "function" || icerik.type.name !== "DilliSayfa") return icerik?.props?.fallback ?? dis.props.fallback;
    return ((await (icerik.type as (x: object) => Promise<unknown>)(icerik.props ?? {})) as Suspense).props.fallback;
  };

  before(async () => {
    o = await kur(SERVER_URL!, DB_NAME, "verili");
    await o.db.insert(s.branches).values(IZMIR);
    istemciKancalari("/panel/zayi");
    sayfa.kacak = (await import("../src/app/panel/raporlar/kacak/page")).default as never;
    sayfa.zayi = (await import("../src/app/panel/zayi/page")).default as never;
    sayfa.tahmini = (await import("../src/app/panel/sayim/tahmini/page")).default as never;
  });

  after(async () => {
    await o?.kapat();
  });

  test("PN13 ve P3: yükleme iskeleti şubeyi bilmez (açıklama ortak, sekme yerine iskelet)", async () => {
    const kacak = await ciz(await iskelet(sayfa.kacak));
    const k = metin(kacak);
    assert.match(k, /Kaçak raporu\s+Şubenin ay sonu sayımıyla beklenen stok arasındaki fark\./);
    assert.doesNotMatch(k, /TL olarak|\bTL\b|Nasıl çalışır|tahmini stok/, "kafenin açıklaması ve uzun metni yok");
    for (const [ad, p] of [["kacak", sayfa.kacak], ["zayi", sayfa.zayi], ["tahmini", sayfa.tahmini]] as const) {
      const html = await ciz(await iskelet(p));
      assert.doesNotMatch(html, /aria-label="Bölüm sekmeleri"|href="\/panel\/(sayim|zayi|tutarlilik|raporlar)/, `${ad}: tipsiz sekme yok`);
      assert.match(html, /class="[^"]*animate-pulse[^"]*h-10 w-48[^"]*rounded-full/, `${ad}: sekmenin yerinde iskelet`);
    }
  });

  test("P3: Tuzla, Marina ve Tümü'de Zayi ve Tahmini stok'un içeriği sekmeleriyle (Sayım · Zayi & ikram · Tutarlılık)", async () => {
    for (const secim of ["tuzla", "marina", ALL_BRANCHES]) {
      await girisYap(o, o.users.admin, secim);
      for (const [ad, p] of [["zayi", sayfa.zayi], ["tahmini", sayfa.tahmini]] as const) {
        const html = await ciz(kok(p).props.children);
        assert.match(html, /aria-label="Bölüm sekmeleri"/, `${secim} ${ad}: sekmeler`);
        for (const h of ["/panel/sayim", "/panel/zayi", "/panel/tutarlilik"]) assert.ok(html.includes(`href="${h}"`), `${secim} ${ad}: ${h}`);
        assert.doesNotMatch(html, /animate-pulse[^"]*h-10 w-48/, `${secim} ${ad}: içerikte iskelet yok`);
      }
    }
  });

  test("Zayi, Tümü ve tek gün: AsilPOS günü olan bütün kasaların listesi, adıyla; tek şubede yalnız o kasanınki", async () => {
    const { putBranchSetting } = await import("../src/server/branch-settings");
    const { ASILPOS_GROUP } = await import("../src/lib/branch-settings/groups");
    const { forgetPosTills } = await import("../src/server/pos/tills");
    const listeler = async (secim: string) => {
      await girisYap(o, o.users.admin, secim);
      return [...(await ciz(kok(sayfa.zayi).props.children)).matchAll(/<h3[^>]*>AsilPOS(?:&#x27;|')ta işaretlenen ikram ve zayi(?:<!-- -->)?((?: · [^<]+)?)<\/h3>/g)].map((x) => x[1]);
    };
    assert.deepEqual(await listeler(ALL_BRANCHES), [" · Marina"], "Tuzla'nın kasası henüz ModPOS");
    const [tuzla] = await o.db.select().from(s.branches).where(eq(s.branches.id, "tuzla"));
    await o.db.update(s.branches).set({ posSource: "asilpos" }).where(eq(s.branches.id, "tuzla"));
    await o.db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, "tuzla", { switchDay: "2026-11-01" }, "deneme"));
    forgetPosTills();
    try {
      assert.deepEqual(await listeler(ALL_BRANCHES), [" · Tuzla", " · Marina"]);
      assert.deepEqual(await listeler("marina"), [""]);
      assert.deepEqual(await listeler("tuzla"), [""]);
      // Mağazada Zayi kapalı (KP-49): kasası AsilPOS günündeyse de "Tümü"de bölümü çıkmaz
      await o.db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, IZMIR.id, { switchDay: "2026-11-01" }, "deneme"));
      forgetPosTills();
      assert.deepEqual(await listeler(ALL_BRANCHES), [" · Tuzla", " · Marina"]);
    } finally {
      await o.db.delete(s.branchSettings).where(eq(s.branchSettings.branchId, IZMIR.id));
      await o.db.update(s.branches).set({ posSource: tuzla.posSource }).where(eq(s.branches.id, "tuzla"));
      forgetPosTills();
    }
  });

  test("KP-49: Zayi'nin kapalı kartı Nairobi'de İngilizce, İzmir'de bugünkü Türkçe; Tuzla, Marina ve Tümü'de kapı açık", async () => {
    const { tipKapisi } = await import("../src/components/panel/tip-kapisi");
    await girisYap(o, o.users.admin, KENYA.id);
    const en = metin(await ciz(kok(sayfa.zayi).props.children));
    assert.match(en, /Waste & comps is not used in this branch\s+Open in Tuzla, Marina\. Choose one of those branches to see it here\./);
    assert.doesNotMatch(en, /kullanılmıyor|şubelerinde açık|O şubeyi seçince/, "kartta Türkçe yok");
    const kart = await ciz(await tipKapisi("/panel/zayi", { admin: true }));
    assert.ok(kart.includes('href="/panel/zayi?sube=tuzla"') && kart.includes('href="/panel/zayi?sube=marina"'), "düğmeler aynı");
    assert.doesNotMatch(kart, /sube=(nairobi|izmir)/, "düğme kapalı şubeye götürmez");
    // Eylemin reddi Türkçe kalır (eylem metni kartın dilinden ayrı)
    const { ekranKapaliHatasi } = await import("../src/server/ekran-tipi");
    assert.equal(await ekranKapaliHatasi("/panel/zayi"), "Zayi & ikram bu şubede kullanılmıyor");
    // Türkiye'deki mağaza: kart bugünkü gibi
    await girisYap(o, o.users.admin, IZMIR.id);
    const tr = metin(await ciz(kok(sayfa.zayi).props.children));
    assert.match(tr, /Zayi & ikram bu şubede kullanılmıyor\s+Tuzla, Marina şubelerinde açık\. O şubeyi seçince burada görünür\./);
    for (const secim of ["tuzla", "marina", ALL_BRANCHES]) {
      await girisYap(o, o.users.admin, secim);
      assert.equal(await tipKapisi("/panel/zayi", { admin: true }), null, `${secim}: açık`);
    }
  });

  test("P10c: toplu atamanın önizlemesinde Kenya şubesi hedef değil; Kenya pasifken önizleme bugünkü gibi", async () => {
    const { previewBackfill } = await import("../src/server/branch-backfill");
    const { backfillReference } = await import("../src/lib/branch-backfill");
    const { listBranches } = await import("../src/server/branches");
    await o.db.update(s.branches).set({ openedOn: "2026-11-13" }).where(eq(s.branches.id, "marina"));
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    const p = await previewBackfill();
    assert.ok(p.ok, "dayanak var");
    if (!p.ok) return;
    const ref = backfillReference(await listBranches());
    assert.ok(ref.ok && ref.targets.some((b) => b.id === KENYA.id), "dayanak Nairobi'yi fiziksel şube sayar");
    assert.deepEqual(p.targets.map((b) => b.id), ["tuzla", "izmir", "marina"], "Nairobi listede yok (sıra dayanağınki: açılış günü, sonra sıra)");
    assert.equal(p.target.id, "tuzla");
    const yabanci = await previewBackfill(KENYA.id);
    assert.ok(yabanci.ok && yabanci.target.id === "tuzla", "Nairobi istense de varsayılan hedef");
    const izmir = await previewBackfill("izmir");
    assert.ok(izmir.ok && izmir.target.id === "izmir", "Türk lirası şubesi seçilebilir");
    // Kenya pasifken (yabancı hedef yok) liste dayanağınkiyle aynı (bugünkü çıktı)
    await o.db.update(s.branches).set({ active: false }).where(eq(s.branches.id, KENYA.id));
    try {
      const bugun = await previewBackfill();
      const ref2 = backfillReference(await listBranches());
      assert.ok(bugun.ok && ref2.ok);
      if (!bugun.ok || !ref2.ok) return;
      assert.deepEqual(bugun.targets, ref2.targets.map((b) => ({ id: b.id, name: b.name })));
      assert.deepEqual(bugun.target, { id: ref2.first.id, name: ref2.first.name });
      const sade = (x: typeof p) => ({ ...x, recent: [] });
      assert.deepEqual(sade(bugun), sade(p), "kayıtlar ve kesim aynı; Nairobi hedef olmadığı için liste de aynı");
    } finally {
      await o.db.update(s.branches).set({ active: true }).where(eq(s.branches.id, KENYA.id));
    }
    // Uygula yabancı hedefi bugünkü metniyle reddeder
    const { applyBackfill } = await import("../src/server/branch-backfill");
    await assert.rejects(applyBackfill({ name: "Yönetici" }, KENYA.id, []), /Nairobi şubesi Kenya şilini ile çalışıyor/);
  });
});
