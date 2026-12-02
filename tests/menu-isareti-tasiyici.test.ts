// Menü işaretinin taşıyıcıları (P4; tasarım docs/planlar/kasa-menu-panelden.md §3.5 A ve B, §6.1; docs/ASILPOS.md ›
// Kasanın menü ucu › İşaretin taşıyıcıları). Sahte fetch, saat ve veritabanı okuyucusuyla:
// - imza: sitenin (`/api/panel/menu/mark`, signedBy) ve Uzaktan'ın (`/api/uzaktan/menu-isareti`, verifyPush) doğrulayıcısıyla
//   aynı kanonik metin; iki deponun sabitlediği vektörler;
// - anahtar yok, kısa ya da kasanın anahtarıyla aynı → Uzaktan'a hiç istek yok; sitesiz şube → siteye istek yok;
// - hedef 500, 404, 503, zaman aşımı, ağ hatası → tur hata fırlatmaz, günlüğe tek satır, sır yok;
// - art arda yazımda istek sayısı sınırlı, sonuncu yine taşınır; işaret değişmediyse istek yok;
// - Tuzla ve Marina ayrı; istek kapsamı dışında yazım bozulmaz; kaynak: touchBranchMenu taşıyıcıyı çağırır.
// Değerler uydurmadır. Çalıştırma: npx tsx --test tests/menu-isareti-tasiyici.test.ts

import assert from "node:assert/strict";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { beforeEach, test } from "node:test";

import { dagitilanBaglantilar } from "../src/lib/asilpos/baglanti-dagitim";
import { KANAL_ALANI, TEL_UZAK_ADRES_ENV, TEL_UZAK_ANAHTAR_ENV } from "../src/lib/asilpos/eski-adlar";
import { sign, verifySignature } from "../src/lib/karaoke/signature";
import {
  isaretHedefleri,
  TASIYICI_ARALIK_MS,
  TASIYICI_BIRLESTIRME_MS,
  TASIYICI_ZAMAN_ASIMI_MS,
  tasiyiciSatiri,
  UZAKTAN_PANEL_ANAHTARI_ENV,
  uzaktanPanelAnahtari,
} from "../src/lib/menu/isaret-tasiyici";
import { merkezUrl, uzaktanKoku } from "../src/lib/yonetim-host";

const require = createRequire(import.meta.url);
{
  // "server-only" Next'in sunucu derlemesi dışında hata fırlatır
  const p = require.resolve("server-only");
  require.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
}
type Tasiyici = typeof import("../src/server/asilpos/menu-isareti-tasiyici");
let mod: Tasiyici;
const tasiyici = async () => (mod ??= await import("../src/server/asilpos/menu-isareti-tasiyici"));

const root = join(__dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

const SITE_KEY = "s".repeat(40);
const PANEL_KEY = "p".repeat(44);
const KASA_KEY = "k".repeat(40);
const ENV = {
  KARAOKE_SYNC_SECRET: SITE_KEY,
  LAFFOGATO_URL: "https://laffogato.net/",
  [UZAKTAN_PANEL_ANAHTARI_ENV]: PANEL_KEY,
  ASILPOS_CLOUD_URL: "https://uzaktan.test",
  ASILPOS_CLOUD_SECRET: KASA_KEY,
};

const TUZLA = { id: "tuzla", kind: "fiziksel" as const, active: true, features: ["site", "karaoke"] };
const MARINA = { id: "marina", kind: "fiziksel" as const, active: true, features: ["site"] };
const SITESIZ = { id: "kadikoy", kind: "fiziksel" as const, active: true, features: [] as string[] };
const ONLINE = { id: "online", kind: "online" as const, active: true, features: null };
const SUBELER = new Map<string, { id: string; kind: "fiziksel" | "online"; active: boolean; features: string[] | null }>(
  [TUZLA, MARINA, SITESIZ, ONLINE].map((b) => [b.id, b]),
);

interface Istek {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
  redirect: RequestRedirect | undefined;
  hasSignal: boolean;
}

/** Sahte ortam: saat ve uyku birlikte ilerler; `yanit` hedefe göre durum ya da hata */
function sahte(o: { env?: Record<string, string | undefined>; yanit?: (url: string) => number | Error; isaret?: Map<string, string> } = {}) {
  let clock = 1_796_436_000_000;
  const istekler: Istek[] = [];
  const satirlar: { uyari: boolean; satir: string }[] = [];
  const isaret = o.isaret ?? new Map([["tuzla", "7.0"], ["marina", "41.1796436000"], ["kadikoy", "3.0"], ["online", "1.0"]]);
  const deps = {
    env: o.env ?? ENV,
    now: () => clock,
    sleep: async (ms: number) => {
      clock += Math.max(0, ms);
      await new Promise((r) => setImmediate(r));
    },
    fetchImpl: (async (input: URL | RequestInfo, init?: RequestInit) => {
      const url = String(input);
      istekler.push({
        url,
        method: String(init?.method),
        headers: { ...(init?.headers as Record<string, string>) },
        body: String(init?.body ?? ""),
        redirect: init?.redirect,
        hasSignal: init?.signal instanceof AbortSignal,
      });
      const y = o.yanit ? o.yanit(url) : 200;
      if (y instanceof Error) throw y;
      return new Response(JSON.stringify({ ok: y < 300 }), { status: y });
    }) as typeof fetch,
    readIsaret: async (id: string) => isaret.get(id) ?? "0.0",
    loadBranch: async (id: string) => SUBELER.get(id) ?? null,
    log: (uyari: boolean, satir: string) => void satirlar.push({ uyari, satir }),
  };
  return { deps, istekler, satirlar, isaret, ilerlet: (ms: number) => (clock += ms) };
}

beforeEach(async () => (await tasiyici()).tasiyiciDurumunuSifirla());

// --------------------------------------------------------------------- İmza

/** Uzaktan'ın doğrulayıcısının kopyası (kasa api/uzaktan.ts › signFor, verifyPush; ±5 dk) */
function uzaktanDogrular(key: string, method: string, url: URL, body: string, headers: Record<string, string>, nowMs: number): boolean {
  const ts = Number(headers["x-laf-timestamp"]);
  const sig = headers["x-laf-signature"] ?? "";
  if (!Number.isFinite(ts) || Math.abs(nowMs / 1000 - ts) > 300 || !sig.startsWith("v1=")) return false;
  const q = [...url.searchParams.entries()]
    .sort(([ak, av], [bk, bv]) => (ak < bk ? -1 : ak > bk ? 1 : av < bv ? -1 : av > bv ? 1 : 0))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");
  const canonical = [String(ts), method.toUpperCase(), url.pathname, q, createHash("sha256").update(body, "utf8").digest("hex")].join("\n");
  const want = Buffer.from(createHmac("sha256", key).update(canonical).digest("hex"));
  const got = Buffer.from(sig.slice(3));
  return want.length === got.length && timingSafeEqual(want, got);
}

test("imza: panelin imza yardımcısı kasa ve sitenin sabitlediği vektörleri verir (aynı kanonik metin)", () => {
  // kasa tests/signature.test.ts ve panel tests/karaoke.test.ts aynı vektörleri sabitler
  const SECRET = "test-secret-0123456789-abcdefghijklmnop";
  const TS = 1760000000;
  assert.equal(
    sign(SECRET, { timestamp: TS, method: "GET", url: new URL("https://laffogato.net/api/panel/karaoke?to=2026-12-31&from=2026-10-20"), body: "" }),
    "13a147fac8db7d7012e86b1a83c230ac4c2a5d15bef73877e3ebe1e6d668a1e4",
  );
  const body = JSON.stringify({ event: "karaoke.changed", at: "2026-10-21T10:00:00.000Z" });
  assert.equal(sign(SECRET, { timestamp: TS, method: "POST", url: new URL("https://ladmin.laffogato.net/api/karaoke/ping"), body }), "1d993513ad228ef2b3c43bc4c32c76d792a20aa4563d31001320cc95cfbd9c69");
});

test("imza: siteye ve Uzaktan'a giden istek iki ucun doğrulayıcısından geçer; yanlış anahtar geçmez", async () => {
  const { isaretiTasi } = await tasiyici();
  const f = sahte();
  await isaretiTasi("marina", f.deps);
  assert.equal(f.istekler.length, 2);
  const site = f.istekler.find((r) => r.url.startsWith("https://laffogato.net/"))!;
  const uzaktan = f.istekler.find((r) => r.url.includes("uzaktan.test"))!;
  // A: sitenin ucu, gövde `{branch}`, panelin site anahtarı
  assert.equal(site.url, "https://laffogato.net/api/panel/menu/mark");
  assert.equal(site.method, "POST");
  assert.deepEqual(JSON.parse(site.body), { branch: "marina" });
  assert.equal(site.headers["content-type"], "application/json");
  const v = (key: string, r: Istek) =>
    verifySignature(key, { method: "POST", url: new URL(r.url), body: r.body, timestamp: r.headers["x-laf-timestamp"], signature: r.headers["x-laf-signature"], now: f.deps.now() });
  assert.ok(v(SITE_KEY, site));
  assert.ok(!v(PANEL_KEY, site));
  // B: Uzaktan'ın ucu, gövde `{sube, isaret}`, ayrı anahtar; Vercel'in ?yol= yeniden yazımından önceki asıl yol imzalanır
  assert.equal(uzaktan.url, "https://uzaktan.test/api/uzaktan/menu-isareti");
  assert.deepEqual(JSON.parse(uzaktan.body), { sube: "marina", isaret: "41.1796436000" });
  assert.ok(uzaktanDogrular(PANEL_KEY, "POST", new URL(uzaktan.url), uzaktan.body, uzaktan.headers, f.deps.now()));
  assert.ok(!uzaktanDogrular(KASA_KEY, "POST", new URL(uzaktan.url), uzaktan.body, uzaktan.headers, f.deps.now()));
  assert.ok(!uzaktanDogrular(SITE_KEY, "POST", new URL(uzaktan.url), uzaktan.body, uzaktan.headers, f.deps.now()));
  // Kısa zaman aşımı, yönlendirme izlenmez
  for (const r of f.istekler) {
    assert.equal(r.redirect, "manual");
    assert.ok(r.hasSignal);
  }
  assert.equal(TASIYICI_ZAMAN_ASIMI_MS, 5_000);
  // Gövdede ve başlıkta anahtar yok
  for (const r of f.istekler) for (const k of [SITE_KEY, PANEL_KEY, KASA_KEY]) assert.ok(!JSON.stringify(r).includes(k));
});

// --------------------------------------------------------------------- Hangi hedef

test("anahtar yok, kısa ya da kasanın anahtarıyla aynı: Uzaktan'a hiç istek gitmez, site sürer", async () => {
  const { isaretiTasi } = await tasiyici();
  assert.equal(uzaktanPanelAnahtari(ENV), PANEL_KEY);
  for (const env of [
    { ...ENV, [UZAKTAN_PANEL_ANAHTARI_ENV]: undefined },
    { ...ENV, [UZAKTAN_PANEL_ANAHTARI_ENV]: "kisa" },
    { ...ENV, [UZAKTAN_PANEL_ANAHTARI_ENV]: ` ${"p".repeat(31)} ` },
    { ...ENV, [UZAKTAN_PANEL_ANAHTARI_ENV]: KASA_KEY },
    { ...ENV, ASILPOS_CLOUD_SECRET: undefined, [TEL_UZAK_ANAHTAR_ENV]: PANEL_KEY },
  ]) {
    (await tasiyici()).tasiyiciDurumunuSifirla();
    assert.equal(uzaktanPanelAnahtari(env), null);
    const f = sahte({ env });
    await isaretiTasi("tuzla", f.deps);
    assert.deepEqual(
      f.istekler.map((r) => r.url),
      ["https://laffogato.net/api/panel/menu/mark"],
    );
  }
});

test("sitesiz şube: siteye istek gitmez, yalnız Uzaktan; site anahtarı yoksa yalnız Uzaktan; ikisi de yoksa hiçbir şey", async () => {
  const { isaretiTasi, menuIsaretiniTasi, tasiyiciAcik } = await tasiyici();
  let f = sahte();
  await isaretiTasi("kadikoy", f.deps);
  assert.deepEqual(f.istekler.map((r) => r.url), ["https://uzaktan.test/api/uzaktan/menu-isareti"]);
  assert.deepEqual(JSON.parse(f.istekler[0].body), { sube: "kadikoy", isaret: "3.0" });

  (await tasiyici()).tasiyiciDurumunuSifirla();
  f = sahte({ env: { ...ENV, KARAOKE_SYNC_SECRET: undefined } });
  await isaretiTasi("tuzla", f.deps);
  assert.deepEqual(f.istekler.map((r) => r.url), ["https://uzaktan.test/api/uzaktan/menu-isareti"]);

  (await tasiyici()).tasiyiciDurumunuSifirla();
  const kapali = { LAFFOGATO_URL: "https://laffogato.net", ASILPOS_CLOUD_URL: "https://uzaktan.test" };
  assert.equal(tasiyiciAcik(kapali), false);
  f = sahte({ env: kapali });
  await isaretiTasi("tuzla", f.deps);
  menuIsaretiniTasi(["tuzla", "marina"], f.deps);
  assert.equal(f.istekler.length, 0);
  assert.equal(f.satirlar.length, 0);

  // Online kanal, kapalı şube, bilinmeyen şube: hiçbir hedef
  (await tasiyici()).tasiyiciDurumunuSifirla();
  f = sahte();
  await isaretiTasi("online", f.deps);
  await isaretiTasi("yok", f.deps);
  assert.equal(f.istekler.length, 0);
  assert.deepEqual(isaretHedefleri({ ...MARINA, active: false }, { siteAnahtari: true, uzaktanAnahtari: true }), { site: false, uzaktan: false });
  assert.deepEqual(isaretHedefleri(MARINA, { siteAnahtari: true, uzaktanAnahtari: true }), { site: true, uzaktan: true });
  assert.deepEqual(isaretHedefleri(SITESIZ, { siteAnahtari: true, uzaktanAnahtari: false }), { site: false, uzaktan: false });
});

test("Uzaktan'ın kökü: ASILPOS_CLOUD_URL'nin https kökeni (eski adı da), yoksa kanalın alan adı; Merkez aynı kökten", () => {
  assert.equal(uzaktanKoku({ ASILPOS_CLOUD_URL: "https://uzaktan.test/" }), "https://uzaktan.test");
  assert.equal(uzaktanKoku({ [TEL_UZAK_ADRES_ENV]: "https://uzak.example.com/yol" }), "https://uzak.example.com");
  assert.equal(uzaktanKoku({ ASILPOS_CLOUD_URL: "http://uzak.example.com" }), `https://${KANAL_ALANI}`);
  assert.equal(uzaktanKoku({}), `https://${KANAL_ALANI}`);
  assert.equal(merkezUrl({ ASILPOS_CLOUD_URL: "https://uzaktan.test/" }), "https://uzaktan.test/merkez");
});

// --------------------------------------------------------------------- Hata yazımı bozmaz

test("hedef 500, 404, 503, zaman aşımı ya da ağ hatası: tur hata fırlatmaz, günlüğe tek satır, sır ve adres yok", async () => {
  const { isaretiTasi } = await tasiyici();
  const durumlar: [string, (url: string) => number | Error, string][] = [
    ["500 ve 404", (url) => (url.includes("uzaktan.test") ? 404 : 500), "site=500 uzaktan=404"],
    ["503", () => 503, "site=503 uzaktan=503"],
    ["zaman aşımı", () => Object.assign(new Error("zaman"), { name: "TimeoutError" }), "site=zaman_asimi uzaktan=zaman_asimi"],
    ["ağ hatası", (url) => (url.includes("uzaktan.test") ? new TypeError("fetch failed") : 200), "site=200 uzaktan=ag_hatasi"],
  ];
  for (const [ad, yanit, beklenen] of durumlar) {
    (await tasiyici()).tasiyiciDurumunuSifirla();
    const f = sahte({ yanit });
    await assert.doesNotReject(isaretiTasi("marina", f.deps), ad);
    assert.equal(f.satirlar.length, 1, ad);
    assert.equal(f.satirlar[0].uyari, true, ad);
    assert.equal(f.satirlar[0].satir, `[asilpos menu-isareti] sube=marina isaret=41.1796436000 ${beklenen}`, ad);
    for (const k of [SITE_KEY, PANEL_KEY, KASA_KEY, "laffogato.net", "https://"]) assert.ok(!f.satirlar[0].satir.includes(k), `${ad}: ${k}`);
  }
  // Okuma hatası (veritabanı): tek satır, yalnız hatanın türü
  (await tasiyici()).tasiyiciDurumunuSifirla();
  const f = sahte();
  f.deps.readIsaret = async () => {
    throw new Error(`bağlantı koptu postgres://kullanici:${KASA_KEY}@db`);
  };
  await assert.doesNotReject(isaretiTasi("marina", f.deps));
  assert.deepEqual(f.satirlar, [{ uyari: true, satir: "[asilpos menu-isareti] sube=marina isaret=? hata=Error" }]);
  assert.equal(f.istekler.length, 0);
  // Başarılı tur bilgi düzeyinde tek satır
  assert.deepEqual(tasiyiciSatiri({ sube: "tuzla", isaret: "7.0", site: "200", uzaktan: "-" }), { uyari: false, satir: "[asilpos menu-isareti] sube=tuzla isaret=7.0 site=200 uzaktan=-" });
});

test("başarısız hedef işaret aynıyken sonraki turda yeniden denenir; başarılı hedef denenmez", async () => {
  const { isaretiTasi } = await tasiyici();
  let siteDurum = 500;
  const f = sahte({ yanit: (url) => (url.includes("uzaktan.test") ? 200 : siteDurum) });
  await isaretiTasi("marina", f.deps);
  assert.equal(f.istekler.length, 2);
  siteDurum = 200;
  await isaretiTasi("marina", f.deps);
  assert.deepEqual(f.istekler.slice(2).map((r) => r.url), ["https://laffogato.net/api/panel/menu/mark"]);
  await isaretiTasi("marina", f.deps);
  assert.equal(f.istekler.length, 3);
});

test("istek kapsamı dışında (betik, test) menuIsaretiniTasi hata fırlatmaz ve hiçbir şey göndermez", async () => {
  const { menuIsaretiniTasi } = await tasiyici();
  const f = sahte();
  assert.doesNotThrow(() => menuIsaretiniTasi(["tuzla", "marina"], f.deps));
  assert.doesNotThrow(() => menuIsaretiniTasi([], f.deps));
  await new Promise((r) => setImmediate(r));
  assert.equal(f.istekler.length, 0);
});

// --------------------------------------------------------------------- Sınır ve birleştirme

test("art arda yazım: aynı anda gelen 20 dokunuş tek tura birleşir; sonraki turlar en az 10 sn arayla, sonuncu taşınır", async () => {
  const { isaretiTasi } = await tasiyici();
  const f = sahte();
  const baslangic = f.deps.now();
  await Promise.all(Array.from({ length: 20 }, () => isaretiTasi("marina", f.deps)));
  // Bir tur: iki hedefe birer istek
  assert.equal(f.istekler.length, 2);
  assert.ok(f.deps.now() - baslangic >= TASIYICI_BIRLESTIRME_MS);
  const ilk = Number(f.istekler[0].headers["x-laf-timestamp"]);

  // Tur bittikten hemen sonra iki yeni yazım (işaret 42 ve 43): ikincisi birincinin turuna katılır, 10 sn dolunca o
  // anki işaret (43) tek turda gider
  f.isaret.set("marina", "42.1796436000");
  const p1 = isaretiTasi("marina", f.deps);
  f.isaret.set("marina", "43.1796436000");
  const p2 = isaretiTasi("marina", f.deps);
  await Promise.all([p1, p2]);
  assert.equal(f.istekler.length, 4);
  assert.deepEqual(JSON.parse(f.istekler.slice(2).find((r) => r.url.includes("uzaktan.test"))!.body), { sube: "marina", isaret: "43.1796436000" });
  assert.ok(Number(f.istekler[2].headers["x-laf-timestamp"]) - ilk >= TASIYICI_ARALIK_MS / 1000);

  // Tur sürerken gelen yazım (istek yoldayken): kaybolmaz, bir sonraki turda gider
  (await tasiyici()).tasiyiciDurumunuSifirla();
  const g = sahte();
  const yol: { birak: (() => void) | null; tutuldu: boolean } = { birak: null, tutuldu: false };
  const asilFetch = g.deps.fetchImpl;
  g.deps.fetchImpl = (async (input: URL | RequestInfo, init?: RequestInit) => {
    if (!yol.tutuldu && String(input).includes("uzaktan.test")) {
      yol.tutuldu = true;
      await new Promise<void>((r) => (yol.birak = r));
    }
    return asilFetch(input, init);
  }) as typeof fetch;
  const ilkTur = isaretiTasi("tuzla", g.deps);
  while (!yol.birak) await new Promise((r) => setImmediate(r));
  g.isaret.set("tuzla", "8.0");
  const ikinci = isaretiTasi("tuzla", g.deps);
  yol.birak();
  // İlk yazımın çağrısı yalnız kendi turunu bekler: ikinci tur gitmeden biter
  await ilkTur;
  assert.deepEqual(g.istekler.filter((r) => r.url.includes("uzaktan.test")).map((r) => JSON.parse(r.body).isaret), ["7.0"]);
  await ikinci;
  const giden = g.istekler.filter((r) => r.url.includes("uzaktan.test")).map((r) => JSON.parse(r.body).isaret);
  assert.deepEqual(giden, ["7.0", "8.0"]);
});

test("uzun art arda yazım serisi: her çağrı yalnız kendi dokunuşunu taşıyan turu bekler, döngünün bütününü değil", async () => {
  const { isaretiTasi } = await tasiyici();
  const f = sahte();
  // 2 dakika boyunca ~8 sn'de bir kayıt: her çağrının bittiği an, başladığı andan aralık + birleştirme + pay kadar sonra
  const sureler: number[] = [];
  const cagrilar: Promise<void>[] = [];
  let n = 41;
  for (let i = 0; i < 15; i++) {
    f.isaret.set("marina", `${n++}.1796436000`);
    const basla = f.deps.now();
    cagrilar.push(isaretiTasi("marina", f.deps).then(() => void sureler.push(f.deps.now() - basla)));
    await f.deps.sleep(8_000);
  }
  await Promise.all(cagrilar);
  assert.equal(sureler.length, 15);
  // Hiçbir çağrı serinin tamamını (2 dk) beklemez
  assert.ok(Math.max(...sureler) <= TASIYICI_ARALIK_MS + TASIYICI_BIRLESTIRME_MS + 8_000, String(Math.max(...sureler)));
  // Serinin son değişikliği yine taşınır; turlar sınırlı (iki tur arası en az 10 sn)
  const uzaktan = f.istekler.filter((r) => r.url.includes("uzaktan.test"));
  assert.equal(JSON.parse(uzaktan.at(-1)!.body).isaret, `${n - 1}.1796436000`);
  const anlar = uzaktan.map((r) => Number(r.headers["x-laf-timestamp"]));
  for (let i = 1; i < anlar.length; i++) assert.ok(anlar[i] - anlar[i - 1] >= TASIYICI_ARALIK_MS / 1000, `${i}: ${anlar[i] - anlar[i - 1]}`);
});

test("askıda kalan tur: çağrı bekleme sınırında bırakır, hata fırlatmaz", async () => {
  const { isaretiTasi } = await tasiyici();
  const f = sahte();
  f.deps.fetchImpl = (() => new Promise<Response>(() => {})) as typeof fetch;
  const deps = { ...f.deps, beklemeSiniriMs: 20 };
  const once = Date.now();
  await assert.doesNotReject(isaretiTasi("tuzla", deps));
  assert.ok(Date.now() - once < 5_000);
});

test("işlemden sonra: after içinde koşan işlemdeki dokunuşlar işlem bitince bir kez kurulur (sitenin çekmesi)", async () => {
  const { isaretleriIslemdenSonraTasi, menuIsaretiniTasi } = await tasiyici();
  const f = sahte();
  const kurulan: (() => Promise<void>)[] = [];
  const deps = { ...f.deps, zamanla: (is: () => Promise<void>) => void kurulan.push(is) };
  // Sarılmadan: dokunuş hemen kurulur (yanıttan sonra)
  menuIsaretiniTasi(["tuzla"], deps);
  assert.equal(kurulan.length, 1);
  kurulan.length = 0;
  const sonuc = await isaretleriIslemdenSonraTasi(async () => {
    menuIsaretiniTasi(["marina"], deps);
    menuIsaretiniTasi(["tuzla", "marina"], deps);
    await new Promise((r) => setImmediate(r));
    // İşlem sürerken hiçbir şey kurulmaz
    assert.equal(kurulan.length, 0);
    return "tamam";
  });
  assert.equal(sonuc, "tamam");
  assert.equal(kurulan.length, 1);
  await kurulan[0]();
  const govdeler = f.istekler.filter((r) => r.url.includes("uzaktan.test")).map((r) => JSON.parse(r.body).sube).sort();
  assert.deepEqual(govdeler, ["marina", "tuzla"]);
  // İşlem hata verse de (geri alındı) kurulur: tur işlenmiş işareti okur, değişmediyse yeniden göndermez
  kurulan.length = 0;
  await assert.rejects(
    isaretleriIslemdenSonraTasi(async () => {
      menuIsaretiniTasi(["marina"], deps);
      throw new Error("çakışma");
    }),
  );
  assert.equal(kurulan.length, 1);
  // Kaynak: sitenin çekmesinin işlemi sarılı
  const sync = read("src/server/site-menu/sync.ts");
  assert.match(sync, /isaretleriIslemdenSonraTasi\(\(\) => getDb\(\)\.transaction\(\(tx\) => applySiteList/);
});

test("işaret değişmediyse istek yok; yalnız işaret oynayan şube taşınır (touchBranchMenu yalnız değişen yazımda çağırır)", async () => {
  const { isaretiTasi } = await tasiyici();
  const f = sahte();
  await isaretiTasi("tuzla", f.deps);
  assert.equal(f.istekler.length, 2);
  f.ilerlet(60_000);
  await isaretiTasi("tuzla", f.deps);
  assert.equal(f.istekler.length, 2);
  assert.equal(f.satirlar.length, 1);
});

test("Tuzla ve Marina ayrı: bir şubenin yazımı öbürünün işaretini taşımaz, sınırı da ayrı", async () => {
  const { isaretiTasi } = await tasiyici();
  const f = sahte();
  await isaretiTasi("marina", f.deps);
  assert.ok(f.istekler.every((r) => r.body.includes("marina") && !r.body.includes("tuzla")));
  assert.equal(f.istekler.length, 2);
  // Marina'nın aralığı Tuzla'yı bekletmez: Tuzla hemen (birleştirme beklemesiyle) gider
  const once = f.deps.now();
  await isaretiTasi("tuzla", f.deps);
  assert.ok(f.deps.now() - once < TASIYICI_ARALIK_MS);
  const tuzla = f.istekler.slice(2);
  assert.equal(tuzla.length, 2);
  assert.ok(tuzla.every((r) => r.body.includes("tuzla") && !r.body.includes("marina")));
  assert.deepEqual(JSON.parse(tuzla.find((r) => r.url.includes("uzaktan.test"))!.body), { sube: "tuzla", isaret: "7.0" });
});

// --------------------------------------------------------------------- Kaynak ve anahtarın yeri

test("kaynak: touchBranchMenu işareti yazdıktan sonra taşıyıcıyı çağırır; taşıyıcı yanıttan sonra (after) çalışır", () => {
  const src = read("src/server/menu/sale-items.ts");
  const fn = src.slice(src.indexOf("export async function touchBranchMenu"), src.indexOf("const idList"));
  assert.ok(fn.indexOf("menuIsaretiniTasi(branchIds)") > fn.indexOf("insert into integration_state"));
  const t = read("src/server/asilpos/menu-isareti-tasiyici.ts");
  assert.match(t, /import \{ after \} from "next\/server"/);
  assert.match(t, /\(deps\.zamanla \?\? after\)\(async \(\) =>/);
  // Bekletmez: touchBranchMenu taşıyıcıyı await etmez
  assert.ok(!/await menuIsaretiniTasi/.test(src));
});

test("Uzaktan'ın panel anahtarı kasaya gitmez: bağlantı yanıtında ve kurulumda yok", () => {
  const env = { ...ENV, ASILPOS_SITE_URL: "https://laffogato.net", ASILPOS_SITE_SECRET: "z".repeat(40) };
  for (const site of [true, false]) {
    const { baglanti } = dagitilanBaglantilar(env, { site });
    assert.ok(!JSON.stringify(baglanti).includes(PANEL_KEY));
    assert.ok(!Object.keys(baglanti).some((k) => k.includes("UZAKTAN_PANEL")));
  }
});
