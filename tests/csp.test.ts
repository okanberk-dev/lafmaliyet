// Content-Security-Policy (src/lib/csp.ts; docs/DEPLOY.md › Güvenlik başlıkları): uygulanan çekirdek + Report-Only tam
// politika (CSP_ENFORCE=1 ile uygulanır), Paraşüt'ün kimlik sunucusu form hedefinde, ihlal raporları kişisel veri ve
// sorgu dizgesi olmadan günlüğe.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { test } from "node:test";

import {
  coreDirectives,
  cspEnforced,
  ELEVENLABS_CONNECT,
  cspHeaders,
  cspLogLine,
  fullDirectives,
  parasutFormOrigins,
  parseCspReports,
  SAYFA_YOLU,
  sayfaCspKurallari,
  WASM_YOLLARI,
  wasmYoluMu,
} from "../src/lib/csp";

const root = join(import.meta.dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const header = (list: { key: string; value: string }[], key: string) => list.find((h) => h.key === key)?.value ?? null;
const directives = (value: string) => new Map(value.split(";").map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));

test("öntanımlı: çekirdek uygulanır, tam politika Report-Only; ikisi de aynı uca rapor eder", () => {
  const h = cspHeaders({ enforce: false, dev: false, env: {} });
  const core = directives(header(h, "Content-Security-Policy")!);
  assert.deepEqual([...core.keys()], ["frame-ancestors", "base-uri", "form-action", "report-uri", "report-to"], "çekirdek yalnız kaynak yüklemesine dokunmayan yönergeler");
  assert.deepEqual(core.get("frame-ancestors"), ["'none'"]);
  assert.deepEqual(core.get("form-action"), ["'self'", "https://id.parasut.com", "https://*.parasut.com"]);
  const full = directives(header(h, "Content-Security-Policy-Report-Only")!);
  assert.deepEqual(full.get("default-src"), ["'self'"]);
  assert.deepEqual(full.get("script-src"), ["'self'", "'unsafe-inline'"], "üretimde eval yok");
  assert.deepEqual(full.get("connect-src"), ["'self'", "https://api.elevenlabs.io", "wss://api.elevenlabs.io"], "başka kökene istek yok; yalnız asistanın ElevenLabs uçları");
  assert.deepEqual(full.get("img-src"), ["'self'", "blob:", "data:", "https://laffogato.net"], "ürün kartının kasadaki görsel önizlemesi: yalnız sitenin kökü");
  assert.deepEqual(full.get("frame-src"), ["'self'", "blob:"], "PDF önizlemesi (blob)");
  assert.deepEqual(full.get("object-src"), ["'none'"]);
  assert.equal(full.has("frame-ancestors"), false, "Report-Only'de yok sayılır, uyarı yazdırmasın");
  assert.deepEqual(full.get("report-uri"), ["/api/csp-rapor"]);
  assert.equal(header(h, "Reporting-Endpoints"), 'csp="/api/csp-rapor"');
});

test("CSP_ENFORCE=1: tek uygulanan başlık (tam politika + çerçeve yasağı); geliştirmede eval ve websocket", () => {
  assert.equal(cspEnforced({ CSP_ENFORCE: "1" }), true);
  assert.equal(cspEnforced({ CSP_ENFORCE: " evet " }), true);
  assert.equal(cspEnforced({ CSP_ENFORCE: "0" }), false);
  assert.equal(cspEnforced({}), false);
  const h = cspHeaders({ enforce: true, dev: false, env: {} });
  assert.equal(header(h, "Content-Security-Policy-Report-Only"), null);
  const csp = directives(header(h, "Content-Security-Policy")!);
  assert.deepEqual(csp.get("frame-ancestors"), ["'none'"]);
  assert.deepEqual(csp.get("default-src"), ["'self'"]);
  assert.deepEqual(csp.get("form-action"), coreDirectives({})["form-action"]);
  const dev = fullDirectives({ dev: true, env: {} });
  assert.ok(dev["script-src"].includes("'unsafe-eval'") && dev["connect-src"].includes("ws:"));
});

test("Paraşüt form hedefi: öntanımlı kimlik sunucusu, ortamdaki https adresleri; bozuk ya da http değer alınmaz", () => {
  assert.deepEqual(parasutFormOrigins({ PARASUT_ISSUER: "https://kimlik.example.com/realms/x", PARASUT_AUTHORIZE_URL: "https://kimlik.example.com/auth?x=1" }), [
    "https://id.parasut.com",
    "https://*.parasut.com",
    "https://kimlik.example.com",
  ]);
  assert.deepEqual(parasutFormOrigins({ PARASUT_ISSUER: "http://id.parasut.com", PARASUT_AUTHORIZE_URL: "çöp" }), ["https://id.parasut.com", "https://*.parasut.com"]);
});

test("ihlal raporu: iki biçim de okunur; adres köken + yol, sorgu ve kişisel veri günlüğe girmez", () => {
  const legacy = JSON.stringify({
    "csp-report": {
      "document-uri": "https://ladmin.laffogato.net/panel/kasa?gun=2026-11-26&ad=Ay%C5%9Fe",
      "violated-directive": "img-src",
      "effective-directive": "img-src",
      "blocked-uri": "https://iz.example.com/p.gif?u=ayse@example.com",
      disposition: "report",
      "source-file": "https://ladmin.laffogato.net/_next/static/chunks/a.js?v=1",
      "line-number": 12,
    },
  });
  assert.deepEqual(parseCspReports(legacy), [
    { directive: "img-src", blocked: "https://iz.example.com/p.gif", page: "/panel/kasa", disposition: "report", source: "https://ladmin.laffogato.net/_next/static/chunks/a.js:12" },
  ]);
  const modern = JSON.stringify([
    { type: "csp-violation", body: { documentURL: "https://ladmin.laffogato.net/giris?next=%2Fpanel", effectiveDirective: "script-src-elem", blockedURL: "inline", disposition: "enforce" } },
    { type: "deprecation", body: {} },
    { type: "csp-violation", body: { documentURL: "https://ladmin.laffogato.net/panel", effectiveDirective: "img-src", blockedURL: "data:image/png;base64,AAAA" } },
  ]);
  const got = parseCspReports(modern);
  assert.deepEqual(got, [
    { directive: "script-src-elem", blocked: "inline", page: "/giris", disposition: "enforce", source: null },
    { directive: "img-src", blocked: "data", page: "/panel", disposition: "enforce", source: null },
  ]);
  assert.equal(cspLogLine(got[0]), "[csp] enforce script-src-elem inline · /giris");
  assert.deepEqual(parseCspReports("çöp"), []);
  assert.deepEqual(parseCspReports("null"), []);
  assert.equal(parseCspReports(JSON.stringify(Array.from({ length: 50 }, () => JSON.parse(modern)[0]))).length, 20, "en çok 20");
});

test("kaynak: başlıklar derlemede next.config'te, yalnız sayfalara; rapor ucu oturumsuz, sınırlı, hep 204, hata kaydına yazar", () => {
  const config = read("next.config.ts");
  assert.match(config, /const CSP_KURALLARI = sayfaCspKurallari\(\{ enforce: cspEnforced\(process\.env\), dev: process\.env\.NODE_ENV === "development", env: process\.env \}\);/);
  assert.match(config, /\{ source: "\/:path\*", headers: SECURITY_HEADERS \},\s*\/\/[^\n]*\n\s*\.\.\.CSP_KURALLARI,\s*\{ source: "\/panel\/:path\*", headers: \[PANEL_PERMISSIONS\] \}/);
  assert.equal(SAYFA_YOLU, "/((?!api/|_next/).*)", "API ve derlenmiş dosyalar hariç (fotoğrafın sandbox CSP'si korunur)");
  const route = read("src/app/api/csp-rapor/route.ts");
  assert.match(route, /export async function POST\(request: Request\)/);
  assert.doesNotMatch(route, /getCurrentUser|requireUser|requireAdmin|getDb/, "oturum yok; veritabanına yalnız hata kaydı (beklemeden) yazar");
  assert.match(route, /const MAX_BYTES = 16 \* 1024;/);
  // Sınırlı satırlar (örnek ve IP başına) hem günlüğe hem hata kaydına; eklentininki yalnız günlüğe (docs/HATA-KAYDI.md;
  // davranışı tests/hata-kaydi-db.test.ts)
  assert.match(route, /const perIp = createLimiter\(\{ limit: 20, windowMs: 60_000 \}\);/);
  assert.match(
    route,
    /if \(logged >= PER_MINUTE \|\| !perIp\.hit\(ip, now\)\) break;\s*logged\+\+;\s*console\.warn\(cspLogLine\(v\)\);\s*const entry = cspEntry\(v\);\s*if \(entry\) void reportError\(entry\);/,
  );
  assert.doesNotMatch(read("src/proxy.ts"), /csp-rapor/, "oturum ara katmanı rapor ucuna dokunmaz");
  // Fotoğraf ucu kendi kısıtlı politikasını taşır
  assert.match(read("src/app/api/foto/[id]/route.ts"), /"Content-Security-Policy": "default-src 'none'; sandbox"/);
});

test("tarayıcıda zod eval denemesi yapmaz: politikada 'unsafe-eval' yok, her sayfa ihlal raporu ürettirmesin", () => {
  // Yerel denetimde (next start + Chromium) her sayfada tek ihlal zod'un `Function("")` denemesiydi
  const instrumentation = read("src/instrumentation-client.ts");
  assert.match(instrumentation, /^import \{ config \} from "zod\/v4\/core";/m);
  assert.match(instrumentation, /^config\(\{ jitless: true \}\);/m, "uygulama kodundan önce, üst düzeyde ve eşzamanlı");
  assert.ok(!fullDirectives({ dev: false, env: {} })["script-src"].includes("'unsafe-eval'"), "üretimde eval'e izin verilmez");
});

/** src altındaki .ts/.tsx dosyaları ve metinleri */
function sources(dir: string, out = new Map<string, string>()): Map<string, string> {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) sources(p, out);
    else if (/\.tsx?$/.test(e.name)) out.set(p, readFileSync(p, "utf8"));
  }
  return out;
}

test("tarayıcı bileşenleri node:crypto'ya ulaşmaz: paketleyicinin crypto-browserify'ı her açılışta eval ihlali ürettirir", () => {
  // Yerel denetimde Şube ayarları'nın AsilPOS kartı imza modülünü (node:crypto) içe aktarıyordu: sayfaya ~0,5 MB
  // crypto-browserify ve onunla gelen `Function(...)` denemesi (script-src eval) gidiyordu
  const src = join(root, "src");
  const text = sources(src);
  const resolve = (from: string, spec: string): string | null => {
    const base = spec.startsWith("@/") ? join(src, spec.slice(2)) : spec.startsWith(".") ? join(dirname(from), spec) : null;
    if (!base) return null;
    return [`${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")].find((c) => text.has(c)) ?? null;
  };
  // Değer içe aktarmaları (yalnız tür olanlar paketlenmez)
  const IMPORT = /^\s*(?:import|export)\s+(?!type\s)[^;]*?\sfrom\s+"([^"]+)"|^\s*import\s+"([^"]+)"/gm;
  const rel = (f: string) => f.slice(src.length + 1);
  const seen = new Map<string, string | null>();
  /** Dosyadan node:crypto'ya giden yol ("a → b → c") ya da null */
  const pathToCrypto = (file: string, stack: Set<string>): string | null => {
    if (seen.has(file)) return seen.get(file)!;
    if (stack.has(file)) return null;
    const body = text.get(file)!;
    // Sunucu eylemi tarayıcıya yalnız başvuru olarak gider; server-only tarayıcıya hiç giremez (derleme durur)
    if (/^\s*["']use server["']/.test(body) || /^import "server-only";/m.test(body)) return null;
    stack.add(file);
    let found: string | null = null;
    for (const m of body.matchAll(IMPORT)) {
      const spec = m[1] ?? m[2];
      if (spec === "crypto" || spec === "node:crypto") found = `${rel(file)} → node:crypto`;
      else {
        const next = resolve(file, spec);
        const deeper = next ? pathToCrypto(next, stack) : null;
        if (deeper) found = `${rel(file)} → ${deeper}`;
      }
      if (found) break;
    }
    stack.delete(file);
    seen.set(file, found);
    return found;
  };
  const clients = [...text.keys()].filter((f) => /^\s*["']use client["']/.test(text.get(f)!));
  assert.ok(clients.length > 50, `tarayıcı bileşenleri bulunamadı (${clients.length})`);
  assert.deepEqual(clients.map((f) => pathToCrypto(f, new Set())).filter(Boolean), [], "tarayıcı bileşeninden node:crypto'ya giden yol");
  // Denetimin kendisi: AsilPOS isteğinin denetimi imza modülü üzerinden node:crypto'ya ulaşır
  assert.equal(pathToCrypto(join(src, "lib/asilpos/request.ts"), new Set()), "lib/asilpos/request.ts → lib/karaoke/signature.ts → node:crypto");
});

test("asistan (ElevenLabs): connect-src yalnız iki uçla genişler; öteki yönergeler aynen, joker ve http yok", () => {
  assert.deepEqual([...ELEVENLABS_CONNECT], ["https://api.elevenlabs.io", "wss://api.elevenlabs.io"]);
  const full = fullDirectives({ dev: false, env: {} });
  assert.deepEqual(full["connect-src"], ["'self'", ...ELEVENLABS_CONNECT]);
  for (const [k, v] of Object.entries(full)) {
    if (k === "connect-src") continue;
    assert.ok(!v.some((x) => /elevenlabs/.test(x)), `${k}: ElevenLabs yalnız connect-src'de`);
  }
  for (const x of full["connect-src"]) assert.doesNotMatch(x, /\*|^http:|^ws:$|^wss:$/, x);
  // Uygulanan çekirdek değişmedi
  assert.deepEqual(Object.keys(coreDirectives({})), ["frame-ancestors", "base-uri", "form-action"]);
});

test("asistan ekranı (PEL-3): script-src gevşemez (blob:, data:, uzak köken, eval yok); LiveKit / WebRTC ucu yok; ses işleme modülleri kendi kökenimizden", () => {
  for (const enforce of [false, true]) {
    const h = cspHeaders({ enforce, dev: false, env: {} });
    const full = directives(header(h, enforce ? "Content-Security-Policy" : "Content-Security-Policy-Report-Only")!);
    assert.deepEqual(full.get("script-src"), ["'self'", "'unsafe-inline'"], "AudioWorklet modülleri script-src'ye bağlı: blob: / data: eklenmedi");
    assert.deepEqual(full.get("connect-src"), ["'self'", ...ELEVENLABS_CONNECT]);
    assert.ok(!full.get("connect-src")!.some((x) => /livekit|residency|api\.us\./.test(x)), "imzalı adresle yalnız websocket: LiveKit ve bölge uçları gerekmez");
  }
  // Tarayıcı imzalı adresle websocket'e bağlanır ve modülleri /asistan-ses/'ten yükler (src/lib/asistan-ses/istemci.ts)
  const istemci = read("src/lib/asistan-ses/istemci.ts");
  assert.match(istemci, /connectionType: "websocket" as const/);
  assert.match(istemci, /rawAudioProcessor: "\/asistan-ses\/rawAudioProcessor\.js"/);
  assert.match(istemci, /audioConcatProcessor: "\/asistan-ses\/audioConcatProcessor\.js"/);
  assert.match(istemci, /workletPaths: \{ \.\.\.SES_ISLEME_YOLLARI \}/);
  // Mikrofon panelde kendi kökenine açık (bas-konuş); panel dışında kapalı
  const config = read("next.config.ts");
  assert.match(config, /const PANEL_PERMISSIONS = \{ key: "Permissions-Policy", value: "camera=\(self\), microphone=\(self\)/);
  // Kamera penceresi açıkken ekran kararmaz (Screen Wake Lock): başlık bu özelliği hiç kapatmaz, varsayılanı (self) geçer
  assert.doesNotMatch(config, /screen-wake-lock=\(\)/, "ekranın açık kalması kapatılmamış");
});

test("img-src'teki site kökü LAFFOGATO_URL'den; https değilse eklenmez", () => {
  const img = (env: Record<string, string | undefined>) => directives(header(cspHeaders({ enforce: true, dev: false, env }), "Content-Security-Policy")!).get("img-src");
  assert.deepEqual(img({ LAFFOGATO_URL: "https://ornek.test/" }), ["'self'", "blob:", "data:", "https://ornek.test"]);
  assert.deepEqual(img({ LAFFOGATO_URL: "http://ornek.test" }), ["'self'", "blob:", "data:"]);
});

// ── Kamerayla barkod okutmanın WebAssembly izni (KP-47b) ─────────────────────────────────────────────────────────

/** KP-47b'den önceki başlıklar (bayt bayt): kafelerin (Tuzla, Marina), "Tümü"nün ve mağazanın öbür sayfalarının başlığı */
const ONCEKI = {
  rapor: [
    { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://id.parasut.com https://*.parasut.com; report-uri /api/csp-rapor; report-to csp" },
    {
      key: "Content-Security-Policy-Report-Only",
      value:
        "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data: https://laffogato.net; font-src 'self' data:; connect-src 'self' https://api.elevenlabs.io wss://api.elevenlabs.io; media-src 'self' blob: data:; worker-src 'self' blob:; frame-src 'self' blob:; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self' https://id.parasut.com https://*.parasut.com; report-uri /api/csp-rapor; report-to csp",
    },
    { key: "Reporting-Endpoints", value: 'csp="/api/csp-rapor"' },
  ],
  uygula: [
    {
      key: "Content-Security-Policy",
      value:
        "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data: https://laffogato.net; font-src 'self' data:; connect-src 'self' https://api.elevenlabs.io wss://api.elevenlabs.io; media-src 'self' blob: data:; worker-src 'self' blob:; frame-src 'self' blob:; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self' https://id.parasut.com https://*.parasut.com; frame-ancestors 'none'; report-uri /api/csp-rapor; report-to csp",
    },
    { key: "Reporting-Endpoints", value: 'csp="/api/csp-rapor"' },
  ],
};

/** Next'in yol eşleyicisi (headers kurallarının `source`u derlemede bununla eşlenir) */
const yolEsle = (createRequire(import.meta.url)("next/dist/shared/lib/router/utils/path-match") as {
  getPathMatch: (yol: string, o?: { strict?: boolean }) => (pathname: string) => false | object;
}).getPathMatch;

/** Bir yola giden CSP başlıkları: kurallar sırayla, aynı başlık adı sonrakiyle ezilir (Next › Header Overriding Behavior) */
function yolunBasliklari(kurallar: ReturnType<typeof sayfaCspKurallari>, yol: string): { key: string; value: string }[] {
  const sonuc = new Map<string, string>();
  for (const k of kurallar) if (yolEsle(k.source, { strict: true })(yol)) for (const h of k.headers) sonuc.set(h.key, h.value);
  return [...sonuc].map(([key, value]) => ({ key, value }));
}

/** src/app'teki sayfaların örnek yolları ([id] → 7, route group atılır) */
function sayfaYollari(): string[] {
  const app = join(root, "src/app");
  const out: string[] = [];
  const gez = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) gez(join(dir, e.name));
      else if (e.name === "page.tsx") {
        const parcalar = dir
          .slice(app.length)
          .split("/")
          .filter((p) => p && !/^\(.*\)$/.test(p) && !p.startsWith("@") && !p.startsWith("_"))
          .map((p) => (/^\[\[?\.\.\./.test(p) ? "a/b" : /^\[.*\]$/.test(p) ? "7" : p));
        out.push(`/${parcalar.join("/")}`);
      }
    }
  };
  gez(app);
  return out.sort();
}

test("WebAssembly izni olmayan sayfaların başlığı KP-47b'den önceyle bayt bayt aynı (Report-Only ve uygulanan kip)", () => {
  for (const [kip, enforce] of [["rapor", false], ["uygula", true]] as const) {
    assert.deepEqual(cspHeaders({ enforce, dev: false, env: {} }), ONCEKI[kip], kip);
    assert.deepEqual(cspHeaders({ enforce, dev: false, env: {}, wasm: false }), ONCEKI[kip], `${kip}: wasm false`);
    const kurallar = sayfaCspKurallari({ enforce, dev: false, env: {} });
    const yollar = sayfaYollari();
    assert.ok(yollar.length > 50 && yollar.includes("/panel") && yollar.includes("/giris"), `${yollar.length} sayfa`);
    const wasmli: string[] = [];
    for (const yol of yollar) {
      const h = yolunBasliklari(kurallar, yol);
      if (wasmYoluMu(yol)) {
        wasmli.push(yol);
        continue;
      }
      assert.deepEqual(h, ONCEKI[kip], `${kip} ${yol}: kafelerin, "Tümü"nün ve mağazanın öbür sayfalarının başlığı değişmez`);
    }
    assert.deepEqual(
      wasmli,
      ["/okutma-kabugu", "/panel/magaza/bolumler-arasi", "/panel/magaza/depo-transferi/7", "/panel/magaza/etiket", "/panel/magaza/mal-kabul/7", "/panel/magaza/sayim/7", "/panel/magaza/stok-cikisi/7", "/panel/magaza/urun-bul", "/panel/magaza/urunler", "/panel/magaza/urunler/7", "/panel/magaza/urunler/yeni"],
      "yalnız kamerayı açabilen mağaza sayfaları",
    );
  }
});

test("kamera sayfalarında tek fark script-src'deki 'wasm-unsafe-eval'; 'unsafe-eval', blob: ve başka köken yok (iki kipte)", () => {
  const ek = (v: string) => v.replace("script-src 'self' 'unsafe-inline';", "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval';");
  for (const [kip, enforce] of [["rapor", false], ["uygula", true]] as const) {
    const beklenen = ONCEKI[kip].map((h) => ({ key: h.key, value: h.key === "Reporting-Endpoints" ? h.value : ek(h.value) }));
    assert.notDeepEqual(beklenen, ONCEKI[kip]);
    assert.deepEqual(cspHeaders({ enforce, dev: false, env: {}, wasm: true }), beklenen, kip);
    const kurallar = sayfaCspKurallari({ enforce, dev: false, env: {} });
    for (const yol of ["/panel/magaza/sayim/12", "/panel/magaza/mal-kabul/3", "/panel/magaza/stok-cikisi/45", "/panel/magaza/depo-transferi/9", "/panel/magaza/bolumler-arasi", "/panel/magaza/urun-bul", "/panel/magaza/etiket", "/panel/magaza/urunler", "/panel/magaza/urunler/7", "/panel/magaza/urunler/yeni", "/okutma-kabugu"]) {
      const h = yolunBasliklari(kurallar, yol);
      assert.deepEqual(h, beklenen, `${kip} ${yol}: başlık adları aynı, hiçbiri iki kez gitmez`);
      const politika = directives(header(h, enforce ? "Content-Security-Policy" : "Content-Security-Policy-Report-Only")!);
      assert.deepEqual(politika.get("script-src"), ["'self'", "'unsafe-inline'", "'wasm-unsafe-eval'"]);
      assert.deepEqual(politika.get("worker-src"), ["'self'", "blob:"], "değişmedi");
    }
  }
  // Uygulanan kipteki mağaza sayfasında tek başlık: wasm'sız genel kural ezilir (iki politika olsaydı ikisi de uygulanırdı)
  const tek = yolunBasliklari(sayfaCspKurallari({ enforce: true, dev: false, env: {} }), "/panel/magaza/sayim/12");
  assert.equal(tek.filter((h) => h.key === "Content-Security-Policy").length, 1);
});

test("WebAssembly yolları: next.config kalıbı ile tarayıcıdaki desen aynı yolları tanır; yalnız belge, Ürün bul ve ürün ekranları", () => {
  const ornek = [
    "/panel/magaza/sayim/7",
    "/panel/magaza/sayim/1234567890",
    "/panel/magaza/sayim/7/",
    "/panel/magaza/sayim",
    "/panel/magaza/sayim/yeni",
    "/panel/magaza/sayim/7/dosya",
    "/panel/magaza/mal-kabul/3",
    "/panel/magaza/mal-kabul/yeni",
    "/panel/magaza/mal-kabul",
    "/panel/magaza/stok-cikisi/4",
    "/panel/magaza/stok-cikisi/yeni",
    "/panel/magaza/urun-bul",
    "/panel/magaza/urun-bul/x",
    "/panel/magaza/etiket",
    "/panel/magaza/etiket/x",
    "/api/magaza/etiket",
    "/panel/magaza/urunler",
    "/panel/magaza/urunler/7",
    "/panel/magaza/urunler/yeni",
    "/panel/magaza/urunler/ice-aktar",
    "/panel/magaza/urunler/7/x",
    "/panel",
    "/panel/kasa",
    "/giris",
    "/api/magaza/sayim/belge",
    "/okutma-kabugu",
    "/okutma-kabugu/x",
  ];
  for (const yol of ornek) {
    const config = WASM_YOLLARI.some((y) => yolEsle(y.source, { strict: true })(yol.replace(/\/$/, "")) !== false);
    assert.equal(wasmYoluMu(yol), config, yol);
  }
  assert.deepEqual(ornek.filter(wasmYoluMu), [
    "/panel/magaza/sayim/7",
    "/panel/magaza/sayim/1234567890",
    "/panel/magaza/sayim/7/",
    "/panel/magaza/mal-kabul/3",
    "/panel/magaza/stok-cikisi/4",
    "/panel/magaza/urun-bul",
    "/panel/magaza/etiket",
    "/panel/magaza/urunler",
    "/panel/magaza/urunler/7",
    "/panel/magaza/urunler/yeni",
    "/okutma-kabugu",
  ]);
  assert.ok(!fullDirectives({ dev: false, env: {} })["script-src"].includes("'wasm-unsafe-eval'"), "öntanımlı politika WebAssembly'ye izin vermez");
});
