// Bilerek bırakılmış beş gösterim artığının kapanışı (KALANLAR.md'de PN13, P3, KP-49, P10c, P12'nin "bilerek kalanlar"ı),
// veritabanısız:
// - PN13: Kaçak raporu yüklenirken açıklama şubeyi bilmeyen ortak cümle; kafenin "TL olarak"ı ve "Nasıl çalışır?"u yok;
// - P3: Zayi ve Tahmini stok yüklenirken sekme yerine aynı boyda iskelet (tipsiz sekme çizilmez);
// - KP-49: tipte kapalı ekranın kartı şubenin dilinde; Türkçe şubede metin bugünküyle aynı;
// - P10c: toplu atamanın hedef listesi ve varsayılanı yalnız Türk lirası şubeleri; Kenya yokken liste aynı;
// - P12: kesirsiz para biriminde küsurat retinin kart ve zil metni; nedensiz eski kayıt bugünkü gibi.
// Veritabanlı yarısı tests/gerekceli-artiklar-db.test.ts. Bütün adlar uydurmadır.
// Çalıştırma: npx tsx --test tests/gerekceli-artiklar.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { before, test } from "node:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { backfillHedefleri, backfillReference } from "../src/lib/branch-backfill";
import { DEFAULT_BRANCHES, type BranchRow } from "../src/lib/branches";
import { KESIR_NEDENI, parseAsilposState, rejectionBells, rejectionText, type AsilposRejection } from "../src/lib/asilpos/status";
import { TIPLI_EKRANLAR, tipKapaliMetni } from "../src/lib/sube-tipi";
import { yalinKaynak } from "./helpers/yalin-kaynak";

const read = (p: string) => yalinKaynak(p);

let FeatureOff: typeof import("../src/components/panel/feature-off").FeatureOff;
let SectionTabsSkeleton: typeof import("../src/components/panel/section-tabs").SectionTabsSkeleton;

before(async () => {
  ({ FeatureOff } = await import("../src/components/panel/feature-off"));
  ({ SectionTabsSkeleton } = await import("../src/components/panel/section-tabs"));
});

// ---------------------------------------------------------------- PN13: Kaçak raporunun yükleme iskeleti

test("PN13: Kaçak raporunun iskeleti şubeyi bilmez: ortak açıklama, kafenin 'TL olarak'ı ve 'Nasıl çalışır?'u yok; içerik başlığı aynı", () => {
  const src = read("src/app/panel/raporlar/kacak/page.tsx");
  const fallback = src.slice(src.indexOf("fallback={", src.indexOf("function DilliSayfa(")), src.indexOf("<LeakContent"));
  const ortak = "Şubenin ay sonu sayımıyla beklenen stok arasındaki fark.";
  assert.ok(fallback.includes(`description="${ortak}"`));
  assert.match(src.slice(0, src.indexOf("function DilliSayfa(")), /<Suspense fallback=\{<PageSkeleton rows=\{10\} \/>\}>/, "dil okunurken başlıksız iskelet");
  assert.match(fallback, /role="admin" yukleniyor \/>/, "sekmelerin yerinde iskelet (mağazanın sekmeleri kafeninkinden az)");
  assert.match(read("src/app/panel/raporlar/header.tsx"), /tabs=\{yukleniyor \? <SectionTabsSkeleton \/> : <SectionTabs section="raporlar" current=\{path\} role=\{role\} tip=\{tip\} para=\{para\} dil=\{dil\} \/>\}/);
  assert.doesNotMatch(fallback, /TL olarak|more=/, "iskelette kafenin açıklaması ve uzun metni yok");
  assert.doesNotMatch(ortak, /\bTL\b|₺|tahmini|para birimi/i, "kafeye de mağazaya da özgü söz yok");
  // İçerik: kafenin açıklaması ve uzun metni bugünkü gibi (bayt aynılığı tests/kacak-magaza-db.test.ts)
  assert.equal((src.match(/description="Şubenin ay sonu sayımıyla tahmini stok arasındaki fark, TL olarak\." more="Tahmini stok: önceki ay sonu sayımı \+/g) ?? []).length, 1, "içerik başlığı kafenin metniyle");
  // Kapalı kart (yalnız Türk lirası olmayan kafede): kafenin "TL"li açıklaması ve uzun metni yok, sekmeler tiple ve parayla
  const kapali = src.slice(src.indexOf("if (kapali) {"), src.indexOf("const sp = await searchParams;"));
  assert.match(kapali, /description="Şubenin ay sonu sayımıyla beklenen stok arasındaki fark\." role="admin" tip=\{await seciliSubeTipi\(\)\} para=\{await seciliParaBirimi\(\)\}/);
  assert.doesNotMatch(kapali, /TL olarak|more=/);
});

// ---------------------------------------------------------------- P3: Zayi ve Tahmini stok'un sekme iskeleti

test("P3: Zayi ve Tahmini stok yüklenirken sekme çizilmez, yerinde aynı boyda iskelet; içerikte sekmeler bugünkü gibi", () => {
  for (const [f, cagri, sekme] of [
    ["src/app/panel/zayi/page.tsx", '<WasteHeader role="staff" yukleniyor />', '<SectionTabs section="stok" current="/panel/zayi" role={role} tip={tip} para={para} />'],
    ["src/app/panel/sayim/tahmini/page.tsx", '<Header role="staff" yukleniyor />', '<SectionTabs  section="stok" current="/panel/sayim" role={role} tip={tip} para={para} />'],
  ] as const) {
    const src = read(f);
    const fallback = src.slice(src.lastIndexOf("fallback={"), src.indexOf("</Suspense>", src.lastIndexOf("fallback={")));
    assert.ok(fallback.includes(cagri), `${f}: iskelet yükleniyor kipinde`);
    assert.ok(src.includes(`tabs={yukleniyor ? <SectionTabsSkeleton /> : ${sekme}}`), `${f}: yüklenirken iskelet, sonra tipli sekmeler`);
    // İçerikteki başlıkların hiçbiri yükleniyor kipinde değil
    assert.equal((src.match(/ yukleniyor \/>/g) ?? []).length, 1, `${f}: yalnız iskelet`);
  }
  const html = renderToStaticMarkup(createElement(SectionTabsSkeleton));
  assert.doesNotMatch(html, /href=|Sayım|Zayi|Tutarlılık/, "iskelette sekme adı ve bağlantı yok");
  // Sekme satırıyla aynı boy: ray 40 px (8 px iç boşluk + 32 px düğme), dokunmatikte 52 px (44 px düğme)
  assert.match(html, /class="[^"]*\bh-10\b[^"]*\brounded-full\b[^"]*pointer-coarse:h-\[52px\]/);
  assert.match(read("src/components/ui/segmented.tsx"), /const track =\s*"inline-flex [^"]*\bp-1\b/);
  assert.match(read("src/components/ui/segmented.tsx"), /const item =\s*"relative inline-flex h-8 pointer-coarse:h-11 /);
});

// ---------------------------------------------------------------- KP-49: tipte kapalı ekranın kartı şubenin dilinde

test("KP-49: tipte kapalı kart şubenin dilinde; Türkçe metin bugünküyle aynı, her ekranın İngilizce adı var", () => {
  // Bugünkü Türkçe metin (tip-kapisi.tsx'te satır içi duruyordu)
  const eski = (e: (typeof TIPLI_EKRANLAR)[number]) => ({
    baslik: `${e.ad} bu şubede kullanılmıyor`,
    neden: e.kosul.isTurleri && e.kosul.ulkeler ? "Kafe şubelerinde ve Türkiye'de kullanılır." : e.kosul.isTurleri ? "Kafe şubelerinde kullanılır." : "Türkiye'deki şubelerde kullanılır.",
  });
  for (const e of TIPLI_EKRANLAR) {
    assert.deepEqual(tipKapaliMetni(e, "tr"), eski(e), e.href);
    assert.ok(e.en.trim() && !/[çğıöşüÇĞİÖŞÜ]/.test(e.en.replace("Paraşüt", "")), `${e.href}: İngilizce ad`);
    const en = tipKapaliMetni(e, "en");
    assert.equal(en.baslik, `${e.en} is not used in this branch`);
    assert.doesNotMatch(`${en.baslik} ${en.neden}`, /kullan|şube|Türkiye/, `${e.href}: İngilizce kartta Türkçe yok`);
  }
  const zayi = TIPLI_EKRANLAR.find((e) => e.href === "/panel/zayi")!;
  assert.deepEqual(tipKapaliMetni(zayi, "en"), { baslik: "Waste & comps is not used in this branch", neden: "Used in café branches." });
  // Mağazanın kendi "Stock count"ıyla karışmaz
  assert.equal(TIPLI_EKRANLAR.find((e) => e.href === "/panel/sayim")?.en, "Ingredient stock count");
  // Kapı şubenin dilini okur; Türkçe şubede (ve dil verilmezse) FeatureOff bugünkü gibi
  const kapi = readFileSync(join(__dirname, "../src/components/panel/tip-kapisi.tsx"), "utf8");
  assert.match(kapi, /const dil: SubeDili = view\.branches\.find\(\(b\) => b\.id === view\.scope\)\?\.locale === "en" \? "en" : "tr";/);
  assert.match(kapi, /<FeatureOff title=\{m\.baslik\} [^>]*emptyText=\{m\.neden\} dil=\{dil\} \/>/);
  assert.match(kapi, /<FeatureOff title=\{ekranParaMetin\(dil\)\.baslik\} [^>]*emptyText=\{paraKapaliNedeni\(path, dil\)\} dil=\{dil\} \/>/, "para biriminin kartı kişinin dilinde");
});

test("KP-49: FeatureOff'un açık şubeler cümlesi şubenin dilinde; Türkçe çıktı bugünkü gibi", () => {
  const tuzla: BranchRow = { id: "tuzla", name: "Tuzla", kind: "fiziksel", posSource: "asilpos", active: true, openedOn: null, sortOrder: 0, features: [], country: "TR", businessType: "kafe", currency: "TRY" };
  const marina: BranchRow = { ...tuzla, id: "marina", name: "Marina", sortOrder: 1 };
  const props = { title: "Zayi & ikram bu şubede kullanılmıyor", path: "/panel/zayi", locked: false, admin: true, emptyText: "Kafe şubelerinde kullanılır." };
  const tr = renderToStaticMarkup(createElement(FeatureOff, { ...props, on: [tuzla, marina] }));
  assert.equal(renderToStaticMarkup(createElement(FeatureOff, { ...props, on: [tuzla, marina], dil: "tr" })), tr, "dil verilmezse Türkçe");
  assert.match(tr, /Tuzla, Marina şubelerinde açık\. O şubeyi seçince burada görünür\./);
  const en = renderToStaticMarkup(createElement(FeatureOff, { ...props, title: "Waste &amp; comps is not used in this branch", emptyText: "Used in café branches.", on: [tuzla, marina], dil: "en" }));
  assert.match(en, /Open in Tuzla, Marina\. Choose one of those branches to see it here\./);
  const tek = renderToStaticMarkup(createElement(FeatureOff, { ...props, on: [tuzla], dil: "en" }));
  assert.match(tek, /Open in Tuzla\. Choose that branch to see it here\./);
  const kilitli = renderToStaticMarkup(createElement(FeatureOff, { ...props, on: [tuzla], dil: "en", locked: true }));
  assert.match(kilitli, />Open in Tuzla\.</, "kilitli kişiye seçme cümlesi yok");
  // Düğmeler ve hedefleri aynı
  for (const h of [tr, en]) assert.ok(h.includes('href="/panel/zayi?sube=tuzla"') && h.includes('href="/panel/zayi?sube=marina"'));
  // Açık şube yoksa çağıranın metni
  assert.match(renderToStaticMarkup(createElement(FeatureOff, { ...props, emptyText: "Used in café branches.", on: [], dil: "en" })), /Used in café branches\./);
});

// ---------------------------------------------------------------- P10c: toplu atamanın hedef listesi

test("P10c: toplu atamanın hedefleri yalnız Türk lirası şubeleri; Kenya yokken liste ve varsayılan bugünkü gibi", () => {
  const sube = (id: string, sortOrder: number, o: Partial<BranchRow> = {}): BranchRow => ({ id, name: id[0].toUpperCase() + id.slice(1), kind: "fiziksel", posSource: "asilpos", active: true, openedOn: null, sortOrder, features: [], ...o });
  // Kenya yok: liste ve varsayılan backfillReference'ınkiyle aynı (aynı nesneler, aynı sıra)
  const bugun = [sube("tuzla", 0), sube("marina", 1, { openedOn: "2026-11-13", currency: "TRY" })];
  const ref = backfillReference(bugun);
  assert.ok(ref.ok);
  if (!ref.ok) return;
  const h = backfillHedefleri(ref.targets, ref.first);
  assert.deepEqual(h.hedefler, ref.targets);
  assert.equal(h.varsayilan, ref.first);
  // Kenya şubesi varken listede yok
  const kenyali = [...bugun, sube("nairobi", 4, { openedOn: "2026-12-01", currency: "KES", country: "KE" })];
  const ref2 = backfillReference(kenyali);
  assert.ok(ref2.ok && ref2.targets.some((b) => b.id === "nairobi"), "dayanak Kenya'yı fiziksel şube sayar");
  if (!ref2.ok) return;
  const h2 = backfillHedefleri(ref2.targets, ref2.first);
  assert.deepEqual(h2.hedefler.map((b) => b.id), ["tuzla", "marina"]);
  assert.equal(h2.varsayilan?.id, "tuzla");
  // İlk açılan şube yabancıysa varsayılan listenin ilki
  const once = [sube("nairobi", 4, { currency: "KES" }), sube("tuzla", 0, { openedOn: "2025-01-01" }), sube("marina", 1, { openedOn: "2026-11-13" })];
  const ref3 = backfillReference(once);
  assert.ok(ref3.ok && ref3.first.id === "nairobi");
  if (!ref3.ok) return;
  assert.equal(backfillHedefleri(ref3.targets, ref3.first).varsayilan?.id, "tuzla");
  // Hiç Türk lirası şubesi yok: varsayılan yok (önizleme nedenini söyler)
  assert.deepEqual(backfillHedefleri([sube("a", 0, { currency: "KES" })], sube("a", 0, { currency: "KES" })), { hedefler: [], varsayilan: null });
  // Para birimi yazılmamış (eski kütük, tohum) şube ana para biriminde sayılır
  assert.deepEqual(backfillHedefleri(DEFAULT_BRANCHES, DEFAULT_BRANCHES[0]).hedefler, DEFAULT_BRANCHES);
  // Önizleme süzer, Uygula'nın kendi reddi aynı kalır
  const server = read("src/server/branch-backfill.ts");
  assert.match(server, /const \{ hedefler, varsayilan \} = backfillHedefleri\(ref\.targets, ref\.first\);/);
  assert.match(server, /if \(hedef && !anaParaSubesi\(hedef\)\) throw new UserError\(backfillForeignTargetText\(target\.name, hedef\.currency\)\);/);
});

// ---------------------------------------------------------------- P12: küsurat retinin metni

const ret = (o: Partial<AsilposRejection> = {}): AsilposRejection => ({ at: "2026-12-09T10:00:00.000Z", status: 400, error: "invalid", field: "lines.6.revenue", date: "2026-12-08", zNo: null, sentZNo: null, clearedAt: null, ...o });

test("P12: kesirsiz para biriminde küsurat reti kartta ve zilde adıyla; nedensiz (eski) kayıt bugünkü gibi", () => {
  const kesir = ret({ reason: KESIR_NEDENI, expected: "KES" });
  assert.equal(
    rejectionText(kesir, "2026-12-09"),
    "Gün sonunda küsuratlı tutar var (8\u00a0Aralık): ilk alan lines.6.revenue. Şubenin para birimi (Kenya şilini) kesirsiz, tutarlar tam sayı olmalı; hiçbir şey yazılmadı. AsilPOS'ta o günün tutarlarını düzeltin, sonra AsilPOS'ta Kasa › Geçmiş günler › o günün Z raporu › Gönder'e basın (AsilPOS kendisi yeniden denemez).",
  );
  // Para birimi kaydı yoksa kod yazılmaz, genel ad
  assert.match(rejectionText(ret({ reason: KESIR_NEDENI }), "2026-12-09"), /Şubenin para birimi \(şubenin para birimi\) kesirsiz/);
  // Nedensiz invalid (sözleşme hatası) ve eski kayıt bugünkü metinle
  const eski = "Gün sonu sözleşmeye uymadı (8\u00a0Aralık): ilk sorunlu alan lines.6.revenue. Hiçbir şey yazılmadı; AsilPOS'un sürümü panelle uyumlu mu? Düzeltilince AsilPOS'ta Kasa › Geçmiş günler › o günün Z raporu › Gönder'e basın (AsilPOS kendisi yeniden denemez).";
  assert.equal(rejectionText(ret(), "2026-12-09"), eski);
  assert.equal(rejectionText(ret({ reason: null }), "2026-12-09"), eski);
  assert.equal(rejectionText(ret({ reason: "baska" }), "2026-12-09"), eski, "tanınmayan neden genel metne düşer");
  // Kayıt okunurken neden korunur; eski kayıtta alan yok
  const durum = parseAsilposState({ rejections: { "2026-12-08": kesir, "2026-12-07": ret({ date: "2026-12-07" }) } });
  assert.equal(durum.rejections["2026-12-08"].reason, KESIR_NEDENI);
  assert.equal(durum.rejections["2026-12-08"].expected, "KES");
  assert.equal(durum.rejections["2026-12-07"].reason ?? null, null);
  // Zil: başlık ve gövde; kimlik (gün ve hata) aynı
  const zil = rejectionBells({ rejections: durum.rejections, switchDay: "2026-12-01", received: {}, branchName: "Nairobi", today: "2026-12-09", now: new Date("2026-12-09T11:00:00Z") });
  const k = zil.find((b) => b.date === "2026-12-08");
  const e = zil.find((b) => b.date === "2026-12-07");
  assert.deepEqual([k?.id.endsWith("-ret-2026-12-08-invalid"), k?.title, k?.body], [true, "Nairobi gün sonu alınamadı: küsuratlı tutar", "8\u00a0Aralık: lines.6.revenue küsuratlı; Kenya şilini kesirsiz. AsilPOS'ta tutarı düzeltin, sonra o günü Gönder'e basın."]);
  assert.deepEqual([e?.title, e?.body], ["Nairobi gün sonu alınamadı: gönderim sözleşmeye uymadı", "7\u00a0Aralık: ilk sorunlu alan lines.6.revenue. AsilPOS'un sürümünü panelle uyumlu yapın, sonra AsilPOS'tan o günü Gönder'e basın."]);
  // Kasaya giden gövde aynı: neden yalnız `kayit`ta
  const ingest = read("src/server/asilpos/ingest.ts");
  assert.match(ingest, /return \{ status: 400, body: \{ error: "invalid", field: kesirli\[0\] \}, kayit: \{ reason: KESIR_NEDENI, expected \} \};/);
  assert.match(read("src/server/asilpos/status.ts"), /if \(r\.kayit\) Object\.assign\(e, \{ reason: r\.kayit\.reason, expected: r\.kayit\.expected \}\);/);
  assert.doesNotMatch(read("src/app/api/pos/gun/route.ts"), /kayit/, "uç gövdeye eklemez");
});
