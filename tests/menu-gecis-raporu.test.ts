// Kasanın geçiş raporu ve `panel` kipine almanın şartı (tasarım docs/planlar/kasa-menu-panelden.md §5.3, §11.1 P6;
// docs/ASILPOS.md › Kasanın geçiş raporu), saf kurallar (src/lib/menu/gecis-raporu.ts) ve kaynaktan sabitlenenler:
// - gövde: kasanın (K4 `raporuGonder`) gönderdiği biçim kabul edilir; sürüm, şube, işaret, kip, an, sayılar, satırlar
//   ve boyut sınırları; bilinmeyen alan atılır; gövdedeki başka şube ayrı sonuç (uç 409);
// - `panel`'e alma şartı: kip `karma`, rapor var, 24 saatten eski değil, engelsiz; kip zaten `panel` ise engel yok;
// - uç: oturumsuz, önbelleksiz, imza gövdeyle, kipe dokunmaz; eylem şartı menü kilidinin altında denetler.
// Veritabanında uçla ve eylemle: tests/menu-gecis-raporu-db.test.ts.
// Çalıştırma: npx tsx --test tests/menu-gecis-raporu.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import {
  engelSayisi,
  GECIS_RAPORU_GENEL_MAX,
  GECIS_RAPORU_MAX_BYTES,
  GECIS_RAPORU_SATIR_MAX,
  GECIS_RAPORU_TAZE_MS,
  GECIS_SATIR_ADI,
  GECIS_SAYI_ADI,
  panelKipiEngeli,
  parseGecisRaporu,
  posMenuRaporKey,
  readKasaBildirimi,
  readSaklananRapor,
  sureMetni,
  type SaklananGecisRaporu,
} from "../src/lib/menu/gecis-raporu";
import { menuKaynagiSecenekleri } from "../src/lib/menu/pos-menu";

const root = join(__dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

/** Kasanın gönderdiği gövde (kasa deposu server/sync/panel-menu.ts › raporuGonder): engelsiz */
const temiz = () => ({
  version: 1,
  sube: "marina",
  isaret: "41.1796436000",
  kaynak: "karma",
  kip: "karma",
  at: "2026-12-05T21:05:00.000Z",
  engelleyen: 0,
  genel: [] as string[],
  sayilar: { eslesen: 131, alanFarki: 1, kasadaVar: 0, eskiSite: 4, paneldeVar: 2, cakisan: 0, yerel: 3, zatenPanel: 5 },
  satirlar: [
    { tur: "alan-farki", ad: "Latte", panelId: "184", siteMenuId: "mnu-0123", detay: "ad: kasada \"Latte\", panelde \"Caffe Latte\"", engeller: false },
    { tur: "panelde-var", ad: "Fıstıklı Kurabiye", panelId: "207", siteMenuId: null, detay: "₺90,00 · Tatlı", engeller: false },
  ] as Record<string, unknown>[],
});
const engelli = () => ({
  ...temiz(),
  engelleyen: 2,
  genel: ["Asil yönetim panelinin listesi tam gelmedi; eksik liste ile geçilmez"],
  satirlar: [{ tur: "kasada-var", ad: "Mocha", panelId: null, siteMenuId: "mnu-0200", detay: "kasada satışta, panelin listesinde yok", engeller: true }],
});
const parse = (body: unknown, expected = "marina") => parseGecisRaporu(JSON.stringify(body), expected);
const NOW = new Date("2026-12-05T21:10:00.000Z");
const sakla = (body: Record<string, unknown>, alindi = "2026-12-05T21:06:00.000Z"): SaklananGecisRaporu => {
  const r = parse(body);
  assert.ok(r.ok);
  return { ...r.data, alindi };
};

test("gövde: kasanın biçimi kabul edilir; an ISO'ya çevrilir, eksik sayı 0, bilinmeyen alan atılır", () => {
  const r = parse({ ...temiz(), panele: "x", kesilen: 3, sayilar: { ...temiz().sayilar, yeni: 9 } });
  assert.ok(r.ok);
  assert.deepEqual(Object.keys(r.data), ["version", "sube", "isaret", "kaynak", "kip", "at", "engelleyen", "genel", "sayilar", "satirlar"]);
  assert.equal(r.data.sayilar.eslesen, 131);
  assert.equal("yeni" in r.data.sayilar, false);
  assert.deepEqual(r.data.satirlar[1], { tur: "panelde-var", ad: "Fıstıklı Kurabiye", panelId: "207", siteMenuId: null, detay: "₺90,00 · Tatlı", engeller: false });
  const { yerel: _y, ...eksik } = temiz().sayilar;
  void _y;
  const e = parse({ ...temiz(), sayilar: eksik, at: "2026-12-05T21:05:00Z" });
  assert.ok(e.ok);
  assert.equal(e.data.sayilar.yerel, 0);
  assert.equal(e.data.at, "2026-12-05T21:05:00.000Z");
  // Tanınmayan satır türü (kasa yeni tür ekleyebilir) adıyla kabul edilir
  assert.ok(parse({ ...temiz(), satirlar: [{ ...temiz().satirlar[0], tur: "yeni-tur" }] }).ok);
  assert.equal(posMenuRaporKey("marina"), "pos_menu_rapor:marina");
});

test("gövde: bozuk alanlar 400'ün alanıyla; gövdedeki başka şube ayrı sonuç (409)", () => {
  const field = (body: unknown, expected = "marina") => {
    const r = parseGecisRaporu(typeof body === "string" ? body : JSON.stringify(body), expected);
    return r.ok ? null : r.field;
  };
  assert.equal(field("{bozuk"), "body");
  assert.equal(field("[]"), "body");
  assert.equal(field({ ...temiz(), version: 2 }), "version");
  assert.equal(field({ ...temiz(), version: "1" }), "version");
  assert.equal(field({ ...temiz(), sube: undefined }), "sube");
  assert.equal(field({ ...temiz(), sube: "Marina!" }), "sube");
  const baska = parse({ ...temiz(), sube: "tuzla" });
  assert.deepEqual(baska, { ok: false, field: "sube", sube: "tuzla", wrongBranch: true });
  assert.equal(field({ ...temiz(), isaret: "41" }), "isaret");
  assert.equal(field({ ...temiz(), kaynak: "kasa" }), "kaynak");
  assert.equal(field({ ...temiz(), kip: null }), "kip");
  assert.equal(field({ ...temiz(), at: "dün" }), "at");
  assert.equal(field({ ...temiz(), engelleyen: -1 }), "engelleyen");
  assert.equal(field({ ...temiz(), engelleyen: 1.5 }), "engelleyen");
  assert.equal(field({ ...temiz(), genel: "x" }), "genel");
  assert.equal(field({ ...temiz(), genel: Array(GECIS_RAPORU_GENEL_MAX + 1).fill("x"), engelleyen: 99 }), "genel");
  assert.equal(field({ ...temiz(), genel: [""], engelleyen: 1 }), "genel.0");
  assert.equal(field({ ...temiz(), sayilar: null }), "sayilar");
  assert.equal(field({ ...temiz(), sayilar: { eslesen: "3" } }), "sayilar.eslesen");
  assert.equal(field({ ...temiz(), satirlar: Array(GECIS_RAPORU_SATIR_MAX + 1).fill(temiz().satirlar[0]) }), "satirlar");
  const satir = (patch: Record<string, unknown>) => field({ ...temiz(), satirlar: [{ ...temiz().satirlar[0], ...patch }] });
  assert.equal(satir({ tur: "Alan Farkı" }), "satirlar.0.tur");
  assert.equal(satir({ ad: "" }), "satirlar.0.ad");
  assert.equal(satir({ ad: "x".repeat(201) }), "satirlar.0.ad");
  assert.equal(satir({ panelId: "1 84" }), "satirlar.0.panelId");
  assert.equal(satir({ panelId: undefined }), "satirlar.0.panelId");
  assert.equal(satir({ siteMenuId: 5 }), "satirlar.0.siteMenuId");
  assert.equal(satir({ detay: "x".repeat(501) }), "satirlar.0.detay");
  assert.equal(satir({ engeller: "evet" }), "satirlar.0.engeller");
  // Engel sayısı gönderilen engelleyen satırlardan ve genel nedenlerden az olamaz (kasa bütün satırlardan sayar)
  assert.equal(field({ ...engelli(), engelleyen: 1 }), "engelleyen");
  assert.ok(parse({ ...engelli(), engelleyen: 7 }).ok, "gönderilmeyen satırlar da sayılır");
  // Sınır: 50 satırlık en uzun gövde 64 KB'a sığar
  const uzun = { ...temiz(), satirlar: Array(GECIS_RAPORU_SATIR_MAX).fill({ tur: "alan-farki", ad: "x".repeat(200), panelId: "1".repeat(40), siteMenuId: "m".repeat(80), detay: "d".repeat(500), engeller: false }) };
  assert.ok(Buffer.byteLength(JSON.stringify(uzun)) < GECIS_RAPORU_MAX_BYTES);
  assert.ok(parse(uzun).ok);
});

test("saklanan rapor: panelin aldığı anla okunur; bozuk ya da başka şubenin satırı rapor yok sayılır", () => {
  const r = sakla(temiz());
  assert.deepEqual(readSaklananRapor(JSON.parse(JSON.stringify(r)), "marina"), r);
  assert.equal(readSaklananRapor(null, "marina"), null);
  assert.equal(readSaklananRapor({ ...r, alindi: undefined }, "marina"), null);
  assert.equal(readSaklananRapor({ ...r, version: 2 }, "marina"), null);
  assert.equal(readSaklananRapor(r, "tuzla"), null);
  // Kasanın menü ucundaki bildirimi
  assert.deepEqual(readKasaBildirimi({ uygulanan: "41.1796436000", kip: "karma", at: "2026-12-05T21:00:00.000Z" }), { uygulanan: "41.1796436000", kip: "karma", at: "2026-12-05T21:00:00.000Z" });
  assert.deepEqual(readKasaBildirimi({ uygulanan: "x", kip: "kasa", at: "dün" }), { uygulanan: null, kip: null, at: null });
  assert.equal(readKasaBildirimi(null), null);
});

test("panel'e alma şartı: kip karma, rapor var, taze ve engelsiz; kip zaten panel ise engel yok", () => {
  const ok = sakla(temiz());
  assert.equal(panelKipiEngeli({ mevcut: "karma", rapor: ok, now: NOW }), null, "engelsiz ve taze");
  assert.equal(panelKipiEngeli({ mevcut: "panel", rapor: null, now: NOW }), null, "zaten panel: eylem hiçbir şey yazmaz");
  assert.match(panelKipiEngeli({ mevcut: "site", rapor: ok, now: NOW }) ?? "", /Önce geçiş dönemine alın/);
  assert.match(panelKipiEngeli({ mevcut: "karma", rapor: null, now: NOW }) ?? "", /Kasanın karşılaştırma raporu yok/);
  // Engelleyen satır (ve genel engel) varken
  const e = sakla(engelli());
  assert.equal(engelSayisi(e), 2);
  assert.match(panelKipiEngeli({ mevcut: "karma", rapor: e, now: NOW }) ?? "", /Kasanın raporunda 2 engel var/);
  // Yalnız satır, yalnız genel neden: ikisi de engeller
  assert.match(panelKipiEngeli({ mevcut: "karma", rapor: sakla({ ...engelli(), genel: [], engelleyen: 1 }), now: NOW }) ?? "", /1 engel/);
  assert.match(panelKipiEngeli({ mevcut: "karma", rapor: sakla({ ...engelli(), satirlar: [], engelleyen: 1 }), now: NOW }) ?? "", /1 engel/);
  // Kasa gönderilmeyen satırlardan saydıysa (satırlar 50'de kesildi) yine engeller
  assert.match(panelKipiEngeli({ mevcut: "karma", rapor: sakla({ ...temiz(), engelleyen: 3 }), now: NOW }) ?? "", /3 engel/);
  // Çok eski rapor: panelin aldığı andan 24 saat
  const eski = sakla(temiz(), new Date(NOW.getTime() - GECIS_RAPORU_TAZE_MS - 60_000).toISOString());
  assert.match(panelKipiEngeli({ mevcut: "karma", rapor: eski, now: NOW }) ?? "", /24 saat önce geldi; çok eski/);
  const sinirda = sakla(temiz(), new Date(NOW.getTime() - GECIS_RAPORU_TAZE_MS).toISOString());
  assert.equal(panelKipiEngeli({ mevcut: "karma", rapor: sinirda, now: NOW }), null);
  // Kasa geçiş dönemindeyken çıkarılmamış rapor
  assert.match(panelKipiEngeli({ mevcut: "karma", rapor: sakla({ ...temiz(), kip: "site" }), now: NOW }) ?? "", /geçiş dönemindeyken çıkarılmamış/);
  assert.deepEqual([sureMetni(0), sureMetni(90_000), sureMetni(3 * 3600_000), sureMetni(50 * 3600_000)], ["1 dakika", "1 dakika", "3 saat", "2 gün"]);
});

test("metinler: kullanıcıya görünen hiçbir metinde eski ad yok", () => {
  const texts = [
    ...Object.values(GECIS_SAYI_ADI),
    ...Object.values(GECIS_SATIR_ADI),
    ...(["site", "karma", "panel"] as const).flatMap((m) => [panelKipiEngeli({ mevcut: m, rapor: null, now: NOW }) ?? ""]),
    panelKipiEngeli({ mevcut: "karma", rapor: sakla(engelli()), now: NOW }) ?? "",
    ...[true, false].flatMap((site) => menuKaynagiSecenekleri(site).flatMap((o) => [o.label, o.text, o.disabled ?? ""])),
    read("src/app/panel/subeler/[id]/menu-kaynagi-card.tsx"),
  ];
  for (const t of texts) assert.doesNotMatch(t, /lafmaliyet|ladmin/i);
});

test("uç: oturumsuz, önbelleksiz, imza gövdeyle, kipe dokunmaz; eylem şartı menü kilidinin altında denetler", () => {
  const route = read("src/app/api/panel/pos/menu/rapor/route.ts");
  assert.match(route, /export async function POST\(request: NextRequest\) \{\s*await connection\(\);/);
  assert.match(route, /"Cache-Control": "no-store"/);
  assert.match(route, /\.\.\.\(await posRequestCaller\(request, body\)\),/, "imza gövdeyle denetlenir");
  assert.doesNotMatch(route, /getCurrentUser|requireUser|requireAdmin/, "oturumla açılmaz");
  assert.doesNotMatch(route, /export async function GET/);
  const core = read("src/server/asilpos/menu-rapor.ts");
  assert.doesNotMatch(core, /writeMenuKaynagi|putBranchSetting|POS_MENU_GROUP|touchBranchMenu/, "rapor kipi ve işareti değiştirmez");
  const receive = core.slice(core.indexOf("export async function receiveMenuRaporu"), core.indexOf("export async function readGecisRaporu"));
  const order = ["checkAsilposRequest(", "input.branchId === null", "wrongBranchBody(", ".hit(branchId", "parseGecisRaporu(", "insert into integration_state"];
  const at = order.map((x) => receive.indexOf(x));
  assert.ok(at.every((i, k) => i > 0 && (k === 0 || i > at[k - 1])), `sıra: ${order.join(" → ")} (${at.join(", ")})`);
  // Ekran ve eylem aynı şartı çağırır
  assert.match(core, /panelEngeli: raporsuz \? null : panelKipiEngeli\(\{ mevcut: kaynak, rapor, now \}, dil\)/);
  assert.match(read("src/server/actions/menu-kaynagi.ts"), /const engel = panelKipiEngeli\(\{ mevcut: before, rapor, now: new Date\(\) \}, "tr"\);/);
});
