/**
 * Kamerayla barkod okutmanın gerçek tarayıcı denemesi (KP-47b; docs/BARKOD.md › Kamerayla okutma › Tarayıcı denemesi).
 * Panelin derlenmiş hali (`next build`, içerik güvenliği politikası UYGULANAN kipte: CSP_ENFORCE=1) kendi portunda ve
 * kendi veritabanında açılır. Chromium'da (Playwright) `getUserMedia` gerçek kamera yerine sayfanın kendi çizdiği EAN-13
 * görüntüsünü (tuval + captureStream; EAN-13 çizimi bu betikte, yeni bağımlılık yok) döndürür. Linux Chromium'da yerel
 * BarcodeDetector yok: çoklu doldurucu ve panelden sunulan WebAssembly gerçekten çalışır.
 *
 * 1. Sayım (personel, 320 px dokunmatik): sayfanın başlığı uygulanan politika ve yalnız `'wasm-unsafe-eval'` eki; ilk yükte
 *    okuyucunun kodu ve WebAssembly yok. "Kamerayla okut" → arka kamera istenir, WebAssembly panelin kökeninden iner
 *    (application/wasm), politika engellemez (ihlal yok); kod okunur, okutma sayıma düşer (satır ve veritabanı), titreşim;
 *    kod karede kaldıkça bir kez; çekilip yeniden gösterilince yeniden sayılır; başka kod da sayılır. Pencere açık kalır.
 *    Sayımın reddettiği ürün (metreyle satılan) pencerede uyarı olarak görünür, hata titreşimi, satır düşmez.
 * 2. Esc ve Kapat pencereyi kapatır, kamera akışı durur (izler "ended"); sekme gizlenince durur, dönünce yeniden açılır;
 *    sayfadan çıkınca (yumuşak geçiş, bileşen kalkar) durur.
 * 3. Sayfaya panelin başka bir yerinden (WebAssembly izni olmayan belge) yumuşak geçişle gelinir: kamera düğmesi sayfayı
 *    bir kez yeniler, pencere kendiliğinden açılır ve "Kamerayı başlat" dokunuşunu bekler (ses dokunuşla açılır), dokunuşla
 *    kamera açılır, okutma sayılır; izinsiz belgede WebAssembly istenmez, ihlal yok.
 * 3b. Ağ kesik: kamera penceresinin parçası inmezse sayım ekranı yerinde kalır, pencerede "yüklenemedi"; WebAssembly
 *    inmezse izin istemi açıkken gelen kamera akışı bırakılır, pencere hatada ve "Yeniden dene"de kalır.
 * 4. Ürün bul (768 px dokunmatik): okutulan kodun ürün kartı ekranda.
 * 5. Masaüstü (1280 px): düğme yazılı, okutma çalışır.
 * 6. Kafe (Tuzla, 320 px): Genel bakış ve mağaza ekranı adresinde kamera düğmesi yok, WebAssembly ve okuyucu kodu
 *    istenmez. Genel bakışın başlığında WebAssembly izni yok; Ürün bul'unkinde var (izin yola bağlı, şubeye değil), ama
 *    o adres kafede yalnız kapıyı gösterir, kod yüklenmez.
 * Her ekranda: yatay taşma yok, kamera düğmesi ve penceredeki düğmeler en az 44 px.
 *
 *   createdb lm_kamera_e2e
 *   DATABASE_URL=postgres://localhost/lm_kamera_e2e npx tsx scripts/predeploy.ts
 *   CSP_ENFORCE=1 DATABASE_URL=postgres://localhost/lm_kamera_e2e npx next build
 *   E2E_DATABASE_URL=postgres://localhost/lm_kamera_e2e npm run barkod:kamera
 *
 * Seçenekler (ortam): E2E_PORT (3927), E2E_EKRAN (ekran görüntülerinin klasörü). Playwright panelin bağımlılığı değil:
 * projede yoksa NODE_PATH'teki kurulum kullanılır. `npm test`'te değil: derleme, tarayıcı ve gerçek zaman ister. Saf
 * kurallar tests/barkod-kamera.test.ts, başlıklar tests/csp.test.ts.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import postgres from "postgres";

const root = process.cwd();
const yukle = createRequire(join(root, "package.json"));

const DB_URL = process.env.E2E_DATABASE_URL?.trim();
const PORT = Number(process.env.E2E_PORT ?? 3927);
const BASE = `http://localhost:${PORT}`;
const EKRAN = process.env.E2E_EKRAN?.trim() || null;
const SUBE = "e2e-kamera";
const EPOSTALAR = ["e2e-kamera-personel@ornek.test", "e2e-kamera-tuzla@ornek.test"];
const SAYIM_YOLU = "/panel/magaza/sayim";
const URUN_BUL_YOLU = "/panel/magaza/urun-bul";
const WASM_YOLU = "/barkod/zxing_reader-3.1.9.wasm";

// ── Kullanılan kadarının tipi (Playwright panelin bağımlılığı değil) ─────────────────────────────────────────────

interface Yanit {
  url(): string;
  status(): number;
  headers(): Record<string, string>;
  request(): { resourceType(): string };
}
interface Konum {
  x: number;
  y: number;
  width: number;
  height: number;
}
interface Oge {
  boundingBox(): Promise<Konum | null>;
}
interface Sayfa {
  goto(url: string, o?: Record<string, unknown>): Promise<Yanit | null>;
  url(): string;
  evaluate<T, A = undefined>(f: (a: A) => T | Promise<T>, a?: A): Promise<T>;
  waitForFunction<A>(f: (a: A) => unknown, a?: A, o?: Record<string, unknown>): Promise<unknown>;
  waitForURL(re: RegExp, o?: Record<string, unknown>): Promise<void>;
  waitForSelector(s: string, o?: Record<string, unknown>): Promise<unknown>;
  waitForEvent(olay: "load", o?: Record<string, unknown>): Promise<unknown>;
  route(desen: string | RegExp, f: (r: { abort(): Promise<void>; continue(): Promise<void> }) => unknown): Promise<void>;
  click(s: string): Promise<void>;
  keyboard: { press(k: string): Promise<void> };
  screenshot(o: Record<string, unknown>): Promise<unknown>;
  addInitScript(betik: string): Promise<void>;
  on(olay: "response", f: (r: Yanit) => void): void;
  on(olay: "pageerror", f: (e: Error) => void): void;
  on(olay: "console", f: (m: { type(): string; text(): string }) => void): void;
  $$(s: string): Promise<Oge[]>;
  close(): Promise<void>;
}
interface Baglam {
  newPage(): Promise<Sayfa>;
  addCookies(c: Record<string, unknown>[]): Promise<void>;
  close(): Promise<void>;
}
interface Tarayici {
  newContext(o?: Record<string, unknown>): Promise<Baglam>;
  close(): Promise<void>;
  version(): string;
}

interface KameraDurumu {
  kod: string | null;
  akislar: MediaStream[];
  istekler: MediaStreamConstraints[];
  titresim: (number | number[])[];
  ihlaller: string[];
  gizli: boolean;
  /** getUserMedia'nın yanıtı bu kadar bekletilir (izin istemi açık; ms) */
  gecikme: number;
}
declare global {
  interface Window {
    __kamera?: KameraDurumu;
  }
}

// ── Yardımcılar ────────────────────────────────────────────────────────────────────────────────────────────────────

const hatalar: string[] = [];
function denetle(kosul: unknown, metin: string): void {
  if (kosul) console.log(`  ✓ ${metin}`);
  else {
    console.log(`  ✗ ${metin}`);
    hatalar.push(metin);
  }
}

/** EAN-13 sağlama hanesi */
function ean13(govde12: string): string {
  let t = 0;
  for (let i = 0; i < 12; i++) t += Number(govde12[i]) * (i % 2 ? 3 : 1);
  return govde12 + String((10 - (t % 10)) % 10);
}

async function bekle(kosul: () => Promise<boolean>, ms: number, ad: string): Promise<void> {
  const son = Date.now() + ms;
  while (Date.now() < son) {
    if (await kosul().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Beklenen olmadı: ${ad}`);
}
const uyu = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Sahte kamera (her belgenin başında): getUserMedia sayfanın çizdiği tuvalin akışını döndürür. Tuvalde `__kamera.kod`
 * EAN-13 olarak çizilir (null: boş beyaz kare); kare her 50 ms yeniden çizilir (akış yeni kare üretsin). Titreşim ve
 * içerik güvenliği ihlalleri kaydedilir; `__kamera.gizli` sayfanın gizlendiğini öykünür
 */
function sahteKamera(): void {
  const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
  const G = ["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"];
  const R = L.map((p) => p.replace(/./g, (c) => (c === "0" ? "1" : "0")));
  const ESLIK = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];
  const bitler = (kod: string) => {
    const ilk = Number(kod[0]);
    let s = "101";
    for (let i = 1; i <= 6; i++) s += ESLIK[ilk][i - 1] === "L" ? L[Number(kod[i])] : G[Number(kod[i])];
    s += "01010";
    for (let i = 7; i <= 12; i++) s += R[Number(kod[i])];
    return `${s}101`;
  };
  const k: KameraDurumu = { kod: null, akislar: [], istekler: [], titresim: [], ihlaller: [], gizli: false, gecikme: 0 };
  window.__kamera = k;
  const tuval = document.createElement("canvas");
  tuval.width = 640;
  tuval.height = 480;
  const c = tuval.getContext("2d")!;
  let sayac = 0;
  const ciz = () => {
    c.fillStyle = "#fff";
    c.fillRect(0, 0, 640, 480);
    if (k.kod) {
      const b = bitler(k.kod);
      const modul = 4;
      const x0 = Math.round((640 - b.length * modul) / 2);
      c.fillStyle = "#000";
      for (let i = 0; i < b.length; i++) if (b[i] === "1") c.fillRect(x0 + i * modul, 120, modul, 220);
    }
    // Köşede değişen bir piksel: akış her seferinde yeni kare üretsin
    c.fillStyle = sayac++ % 2 ? "#fefefe" : "#fdfdfd";
    c.fillRect(0, 0, 1, 1);
  };
  setInterval(ciz, 50);
  ciz();
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: async (istek: MediaStreamConstraints) => {
        k.istekler.push(JSON.parse(JSON.stringify(istek)));
        if (k.gecikme) await new Promise((r) => setTimeout(r, k.gecikme));
        const akis = tuval.captureStream(20);
        k.akislar.push(akis);
        return akis;
      },
      enumerateDevices: async () => [],
    },
  });
  Object.defineProperty(navigator, "vibrate", { configurable: true, value: (d: number | number[]) => (k.titresim.push(d), true) });
  // Sekmenin gizlenmesi öykünmesi (Playwright'ta sekme hep görünür)
  Object.defineProperty(document, "hidden", { configurable: true, get: () => k.gizli });
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (k.gizli ? "hidden" : "visible") });
  document.addEventListener("securitypolicyviolation", (e) => k.ihlaller.push(`${e.effectiveDirective} ${e.blockedURI} (${e.disposition})`));
}

// ── Sunucu ─────────────────────────────────────────────────────────────────────────────────────────────────────

function sunucuyuAc(env: Record<string, string>): ChildProcess {
  const p = spawn(process.execPath, [join(root, "node_modules/next/dist/bin/next"), "start", "-p", String(PORT)], {
    cwd: root,
    env: { ...process.env, ...env, NODE_ENV: "production", PORT: String(PORT) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  p.stderr?.on("data", (d: Buffer) => {
    const m = d.toString();
    if (/error/i.test(m)) process.stderr.write(`  [sunucu] ${m.slice(0, 300)}`);
  });
  return p;
}

async function sunucuyuKapat(p: ChildProcess): Promise<void> {
  if (p.exitCode !== null) return;
  await new Promise<void>((r) => {
    p.once("exit", () => r());
    p.kill("SIGTERM");
    setTimeout(() => p.kill("SIGKILL"), 5_000);
  });
}

// ── Veri ───────────────────────────────────────────────────────────────────────────────────────────────────────

interface Kisi {
  id: number;
  name: string;
  role: "manager" | "staff";
  branchId: string;
  sv: number;
}

const URUNLER = [ean13("629100000001"), ean13("629100000002"), ean13("629100000003")];
/** Metreyle satılan ürün: sayım reddeder (adetle sayılmaz) */
const KESIRLI = ean13("629100000004");

async function hazirla(sql: postgres.Sql): Promise<{ personel: Kisi; tuzla: Kisi }> {
  const belgeler = sql`SELECT id FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM magaza_stok_cihazlari WHERE belge_id IN (${belgeler})`;
  await sql`DELETE FROM magaza_stok_belge_satirlari WHERE belge_id IN (${belgeler})`;
  await sql`DELETE FROM magaza_stok_okutmalari WHERE belge_id IN (${belgeler})`;
  await sql`DELETE FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM perakende_urunler WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM activity_log WHERE user_id IN (SELECT id FROM users WHERE email IN ${sql(EPOSTALAR)})`.catch(() => {});
  await sql`DELETE FROM users WHERE email IN ${sql(EPOSTALAR)}`;
  await sql`DELETE FROM branches WHERE id = ${SUBE}`;
  await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order, country, currency, business_type, sector, locale, features)
            VALUES (${SUBE}, 'Westlands E2E', 'fiziksel', 'asilpos', true, 44, 'KE', 'KES', 'perakende', 'ev_yasam', 'en', ${sql.array(["barkod", "varyant", "stok", "malkabul", "sayim"])})`;
  // Tuzla (kafe): başlangıç verisinde yoksa eklenir
  await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order, country, currency, business_type, locale, features)
            VALUES ('tuzla', 'Tuzla', 'fiziksel', 'asilpos', true, 0, 'TR', 'TRY', 'kafe', 'tr', ${sql.array(["siparis", "garson"])}) ON CONFLICT (id) DO NOTHING`;
  const kisi = async (name: string, email: string, role: Kisi["role"], sube: string): Promise<Kisi> => {
    const [r] = await sql<{ id: number; session_version: number }[]>`
      INSERT INTO users (name, email, role, branch_id, password_hash) VALUES (${name}, ${email}, ${role}, ${sube}, 'x') RETURNING id, session_version`;
    return { id: r.id, name, role, branchId: sube, sv: r.session_version };
  };
  const personel = await kisi("Akinyi", EPOSTALAR[0], "staff", SUBE);
  const tuzla = await kisi("Ayşe", EPOSTALAR[1], "staff", "tuzla");
  const satirlar = URUNLER.map((barkod, i) => ({ branch_id: SUBE, ad: ["Bath towel Grey", "Cushion cover Beige", "Table runner Blue"][i], barkod, kategori_yolu: "Living > Textiles", satis_birimi: "adet", fiyat: 1_500_00 + i }));
  satirlar.push({ branch_id: SUBE, ad: "Curtain fabric", barkod: KESIRLI, kategori_yolu: "Living > Textiles", satis_birimi: "metre", fiyat: 900_00 });
  await sql`INSERT INTO perakende_urunler ${sql(satirlar)}`;
  return { personel, tuzla };
}

// ── Tarayıcıda ──────────────────────────────────────────────────────────────────────────────────────────────────

const DOKUNMATIK = (w: number, h: number) => ({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "en-GB" });

/** Ekrandaki istekler: WebAssembly ve okuyucunun (zxing) kodu */
interface Istekler {
  wasm: { url: string; status: number; tur: string }[];
  betikler: string[];
}

async function duzen(sayfa: Sayfa, ad: string): Promise<void> {
  const d = await sayfa.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  denetle(d.sw <= d.cw, `${ad}: yatay taşma yok (${d.sw} / ${d.cw} px)`);
  const kucuk: string[] = [];
  for (const o of await sayfa.$$("[data-kamera-dugmesi], [data-kamera-penceresi][open] button")) {
    const k = await o.boundingBox();
    if (k && k.width > 0 && (k.height < 44 || k.width < 44)) kucuk.push(`${Math.round(k.width)}x${Math.round(k.height)}`);
  }
  denetle(kucuk.length === 0, `${ad}: kamera düğmesi ve penceredeki düğmeler en az 44 px${kucuk.length ? ` (küçük: ${kucuk.join(", ")})` : ""}`);
}

async function ekran(sayfa: Sayfa, ad: string): Promise<void> {
  if (!EKRAN) return;
  await sayfa.screenshot({ path: join(EKRAN, `${ad}.png`), fullPage: false });
}

/** Açık akışların hepsi durdu mu (izler "ended") */
const akislarDurdu = (sayfa: Sayfa) => sayfa.evaluate(() => window.__kamera!.akislar.every((a) => a.getTracks().every((t) => t.readyState === "ended")));
const pencereDurumu = (sayfa: Sayfa) => sayfa.evaluate(() => document.querySelector("[data-kamera-penceresi]")?.getAttribute("data-durum") ?? null);
const satirSayisi = (sayfa: Sayfa, kod: string) => sayfa.evaluate((k) => document.querySelectorAll(`[data-okutma-satiri="${k}"]`).length, kod);

async function pencereyiAc(sayfa: Sayfa): Promise<void> {
  await sayfa.click("[data-kamera-dugmesi]");
  try {
    await sayfa.waitForSelector("[data-kamera-penceresi][data-durum='canli']", { timeout: 30_000 });
  } catch (e) {
    const p = await sayfa.evaluate(() => {
      const d = document.querySelector("[data-kamera-penceresi]");
      return d ? `durum ${d.getAttribute("data-durum")}, hata ${d.getAttribute("data-hata")}, algılayıcı ${d.getAttribute("data-algilayici")}` : "pencere yok";
    });
    throw new Error(`Kamera penceresi açılmadı (${p})`, { cause: e });
  }
}

/** Kod kameraya gösterilir, pencerenin son okuduğu o kod olana dek beklenir */
async function goster(sayfa: Sayfa, kod: string | null): Promise<void> {
  await sayfa.evaluate((k) => void (window.__kamera!.kod = k), kod);
  if (kod) await sayfa.waitForFunction((k) => document.querySelector("[data-kamera-kod]")?.getAttribute("data-kamera-kod") === k, kod, { timeout: 15_000 });
}

/** Adres bu bilgisayardaki bir Postgres mi: ana makine adı ayrıştırılıp tam eşitlikle (kullanıcı adında ya da alt alan
 * adında geçen "localhost" yetmez; ör. postgres://localhost@uzak.ornek.com/x, postgres://127.0.0.1.ornek.com/x) */
function yerelVeritabani(adres: string): boolean {
  let u: URL;
  try {
    u = new URL(adres);
  } catch {
    return false;
  }
  return /^postgres(ql)?:$/.test(u.protocol) && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
}

async function main() {
  if (!DB_URL) {
    console.error("E2E_DATABASE_URL tanımlı değil (bu bilgisayardaki, göçleri uygulanmış bir veritabanı).");
    process.exit(2);
  }
  if (!yerelVeritabani(DB_URL)) {
    console.error("E2E_DATABASE_URL bu bilgisayardaki bir Postgres olmalı: deneme şube, kişi ve ürün yazar.");
    process.exit(2);
  }
  let pw: { chromium: { launch(): Promise<Tarayici> } };
  try {
    pw = yukle("playwright");
  } catch {
    try {
      pw = createRequire(join(process.env.NODE_PATH ?? "/nonexistent", "x.js"))("playwright");
    } catch {
      console.error("Playwright bulunamadı: NODE_PATH'e Playwright'ın kurulu olduğu node_modules'ü verin.");
      process.exit(2);
    }
  }
  if (EKRAN) mkdirSync(EKRAN, { recursive: true });

  // Oturum imzası: sunucuyla aynı (rastgele, yazdırılmaz) anahtar
  const AUTH_SECRET = randomBytes(36).toString("base64url");
  Object.assign(process.env, { AUTH_SECRET, NODE_ENV: "production", DATABASE_URL: DB_URL });
  const req = createRequire(join(root, "scripts/x.js"));
  const sOnly = req.resolve("server-only");
  req.cache[sOnly] = { id: sOnly, filename: sOnly, loaded: true, exports: {} } as unknown as NodeJS.Module;
  const session = (await import("../src/server/auth/session")) as typeof import("../src/server/auth/session");
  const b = await import("../src/server/perakende/stok-belgesi");
  const imzala = (k: Kisi) => session.signSession({ sub: String(k.id), name: k.name, role: k.role, sv: k.sv });

  const sql = postgres(DB_URL, { max: 2, onnotice: () => {} });
  const env = { DATABASE_URL: DB_URL, AUTH_SECRET, ADMIN_2FA_OPTIONAL: "1" };
  let sunucu: ChildProcess | null = null;
  const tarayici = await pw.chromium.launch();
  const baglamlar: Baglam[] = [];

  /** Kişinin oturumu, sahte kamera ve istek kaydı */
  const oturumlu = async (k: Kisi, o: Record<string, unknown>): Promise<{ sayfa: Sayfa; istekler: Istekler }> => {
    const baglam = await tarayici.newContext(o);
    baglamlar.push(baglam);
    const guvenli = session.SESSION_COOKIE.startsWith("__Host-");
    await baglam.addCookies([{ name: session.SESSION_COOKIE, value: await imzala(k), url: guvenli ? BASE.replace(/^http:/, "https:") : BASE, httpOnly: true, secure: guvenli, sameSite: "Lax" }]);
    const sayfa = await baglam.newPage();
    sayfa.on("pageerror", (e) => hatalar.push(`sayfa hatası (${k.name}): ${e.message}`));
    sayfa.on("console", (m) => {
      if (m.type() === "error") console.log(`  [konsol] ${m.text().slice(0, 300)}`);
    });
    // Metin olarak: tsx (esbuild) iç işlevlere ad yardımcısı (__name) ekler, sayfada o yardımcı yok
    await sayfa.addInitScript(`var __name = (f) => f; (${sahteKamera.toString()})();`);
    const istekler: Istekler = { wasm: [], betikler: [] };
    sayfa.on("response", (r) => {
      if (/\.wasm(\?|$)/.test(r.url())) istekler.wasm.push({ url: r.url(), status: r.status(), tur: r.headers()["content-type"] ?? "" });
      if (r.request().resourceType() === "script") istekler.betikler.push(r.url());
    });
    return { sayfa, istekler };
  };
  /** Betiklerden okuyucunun (zxing) kodunu taşıyanlar */
  const zxingBetikleri = async (sayfa: Sayfa, betikler: string[]) =>
    sayfa.evaluate(async (l) => {
      const out: string[] = [];
      for (const u of l) {
        const t = await fetch(u).then((r) => r.text(), () => "");
        if (/zxing/i.test(t)) out.push(new URL(u).pathname);
      }
      return out;
    }, betikler);

  try {
    console.log("Veri: mağaza (KES, İngilizce), üç ürün, sayım; Tuzla (kafe)");
    const { personel, tuzla } = await hazirla(sql);
    const stokKisi = { id: personel.id, name: personel.name, role: personel.role, branchId: personel.branchId };
    const sayim = (await b.belgeAc(stokKisi, SUBE, { tur: "sayim", kapsam: "tam" })).id;
    sunucu = sunucuyuAc(env);
    await bekle(async () => (await fetch(`${BASE}/giris`, { redirect: "manual" })).status < 500, 60_000, "sunucu açılmadı");
    console.log(`Sunucu ${BASE}, Chromium ${tarayici.version()}, sayım #${sayim}`);

    // 1. Sayım, 320 px dokunmatik
    console.log("1. Sayım (personel, 320 px): kamerayla okutma");
    const p = await oturumlu(personel, DOKUNMATIK(320, 640));
    const yanit = await p.sayfa.goto(`${BASE}${SAYIM_YOLU}/${sayim}`, { waitUntil: "networkidle" });
    const basliklar = yanit?.headers() ?? {};
    const politika = basliklar["content-security-policy"] ?? "";
    denetle(!basliklar["content-security-policy-report-only"] && /default-src 'self'/.test(politika), "politika uygulanan kipte (CSP_ENFORCE=1 ile derlendi)");
    denetle(/script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval';/.test(politika) && !/'unsafe-eval'/.test(politika), "sayım sayfasının başlığında yalnız 'wasm-unsafe-eval' eki");
    await p.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
    const yerel = await p.sayfa.evaluate(() => "BarcodeDetector" in window);
    console.log(`  (yerel BarcodeDetector: ${yerel ? "var" : "yok"})`);
    denetle(p.istekler.wasm.length === 0, "ilk yükte WebAssembly istenmez");
    const ilkBetikler = [...p.istekler.betikler];
    denetle((await zxingBetikleri(p.sayfa, ilkBetikler)).length === 0, `ilk yükte okuyucunun kodu yok (${ilkBetikler.length} betik)`);
    await duzen(p.sayfa, "Sayım 320 px");
    await ekran(p.sayfa, "sayim-320");
    await pencereyiAc(p.sayfa);
    const algilayici = await p.sayfa.evaluate(() => document.querySelector("[data-kamera-penceresi]")?.getAttribute("data-algilayici"));
    denetle(algilayici === (yerel ? "yerel" : "dolgu"), `algılayıcı: ${algilayici}`);
    const istek = await p.sayfa.evaluate(() => window.__kamera!.istekler[0]);
    denetle(JSON.stringify(istek?.video).includes('"facingMode":{"ideal":"environment"}') && istek?.audio === false, "arka kamera istendi, ses istenmedi");
    await goster(p.sayfa, URUNLER[0]);
    if (!yerel) {
      const w = p.istekler.wasm;
      denetle(w.length === 1 && new URL(w[0].url).origin === BASE && new URL(w[0].url).pathname === WASM_YOLU && w[0].status === 200, `WebAssembly panelin kökeninden (${w.map((x) => `${new URL(x.url).pathname} ${x.status}`).join(", ")})`);
      denetle(w[0]?.tur.startsWith("application/wasm"), `WebAssembly türü application/wasm (${w[0]?.tur})`);
      const yeni = await zxingBetikleri(p.sayfa, p.istekler.betikler.filter((u) => !ilkBetikler.includes(u)));
      denetle(yeni.length >= 1, `okuyucunun kodu kamera açılınca yüklendi (${yeni.join(", ")})`);
    }
    await p.sayfa.waitForFunction((k) => document.querySelectorAll(`[data-okutma-satiri="${k}"]`).length === 1, URUNLER[0], { timeout: 10_000 });
    denetle(true, "kod okundu, okutma sayıma düştü");
    denetle((await p.sayfa.evaluate(() => window.__kamera!.titresim)).includes(40), "okutmanın titreşimi (aynı geri bildirim)");
    await ekran(p.sayfa, "kamera-320");
    await duzen(p.sayfa, "Kamera penceresi 320 px");
    await uyu(3_000);
    denetle((await satirSayisi(p.sayfa, URUNLER[0])) === 1, "kod 3 sn karede kaldı: bir kez sayıldı (susturma)");
    await goster(p.sayfa, null);
    await uyu(2_000);
    await goster(p.sayfa, URUNLER[0]);
    await p.sayfa.waitForFunction((k) => document.querySelectorAll(`[data-okutma-satiri="${k}"]`).length === 2, URUNLER[0], { timeout: 10_000 }).catch(() => {});
    denetle((await satirSayisi(p.sayfa, URUNLER[0])) === 2, "çekilip yeniden gösterilen ürün yeniden sayıldı (art arda okutma)");
    await goster(p.sayfa, URUNLER[1]);
    await p.sayfa.waitForFunction((k) => document.querySelectorAll(`[data-okutma-satiri="${k}"]`).length === 1, URUNLER[1], { timeout: 10_000 }).catch(() => {});
    denetle((await satirSayisi(p.sayfa, URUNLER[1])) === 1, "başka kod da sayıldı; pencere açık kaldı");
    denetle((await pencereDurumu(p.sayfa)) === "canli", "pencere okutmadan sonra açık");
    // Sayımın reddettiği ürün (metreyle satılır): ret pencerede görünür (ekranın uyarısı pencerenin arkasında kalırdı)
    const titresimOnce = (await p.sayfa.evaluate(() => window.__kamera!.titresim)).length;
    await goster(p.sayfa, KESIRLI);
    const ret = await p.sayfa.evaluate(() => {
      const e = document.querySelector("[data-kamera-son]");
      return { tur: e?.getAttribute("data-kamera-son"), metin: e?.textContent ?? "" };
    });
    denetle(ret.tur === "okunamadi" && /Curtain fabric isn't counted in units/.test(ret.metin), `sayımın reti pencerede uyarı olarak (${ret.tur}: ${ret.metin})`);
    const yeniTitresim = (await p.sayfa.evaluate(() => window.__kamera!.titresim)).slice(titresimOnce);
    denetle(yeniTitresim.length === 1 && JSON.stringify(yeniTitresim[0]) === JSON.stringify([120, 80, 120]), `retle hata titreşimi, başarı değil (${JSON.stringify(yeniTitresim)})`);
    denetle((await satirSayisi(p.sayfa, KESIRLI)) === 0, "reddedilen ürün sayıma düşmedi");
    await bekle(async () => Number((await sql<{ n: string }[]>`SELECT count(*) AS n FROM magaza_stok_okutmalari WHERE belge_id = ${sayim}`)[0].n) >= 3, 30_000, "okutmalar yazılmadı").catch(() => {});
    const yazilan = await sql<{ barkod: string; n: string }[]>`SELECT barkod, count(*) AS n FROM magaza_stok_okutmalari WHERE belge_id = ${sayim} GROUP BY barkod ORDER BY barkod`;
    denetle(JSON.stringify(yazilan.map((x) => [x.barkod, Number(x.n)])) === JSON.stringify([[URUNLER[0], 2], [URUNLER[1], 1]]), `veritabanında okutmalar (${yazilan.map((x) => `${x.barkod}×${x.n}`).join(", ")})`);
    denetle((await p.sayfa.evaluate(() => window.__kamera!.ihlaller)).length === 0, `içerik güvenliği ihlali yok (${(await p.sayfa.evaluate(() => window.__kamera!.ihlaller)).join("; ")})`);

    // 2. Kapanış ve akışın durması
    console.log("2. Esc, Kapat, sekme gizlenince ve sayfadan çıkınca kamera durur");
    await goster(p.sayfa, null);
    await p.sayfa.keyboard.press("Escape");
    await p.sayfa.waitForFunction(() => !document.querySelector("[data-kamera-penceresi]"), undefined, { timeout: 5_000 }).catch(() => {});
    denetle((await pencereDurumu(p.sayfa)) === null && (await akislarDurdu(p.sayfa)), "Esc pencereyi kapattı, kamera akışı durdu");
    denetle(await p.sayfa.evaluate(() => document.activeElement?.hasAttribute("data-barkod-kutusu") ?? false), "odak okutma kutusuna döndü");
    await pencereyiAc(p.sayfa);
    await p.sayfa.click("[data-kamera-penceresi] footer button");
    await p.sayfa.waitForFunction(() => !document.querySelector("[data-kamera-penceresi]"), undefined, { timeout: 5_000 }).catch(() => {});
    denetle((await pencereDurumu(p.sayfa)) === null && (await akislarDurdu(p.sayfa)), "Kapat pencereyi kapattı, kamera akışı durdu");
    await pencereyiAc(p.sayfa);
    const akisSayisi = await p.sayfa.evaluate(() => window.__kamera!.akislar.length);
    await p.sayfa.evaluate(() => {
      window.__kamera!.gizli = true;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await p.sayfa.waitForSelector("[data-kamera-penceresi][data-durum='duraklatildi']", { timeout: 5_000 }).catch(() => {});
    denetle((await pencereDurumu(p.sayfa)) === "duraklatildi" && (await akislarDurdu(p.sayfa)), "sekme gizlenince kamera durdu");
    await p.sayfa.evaluate(() => {
      window.__kamera!.gizli = false;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await p.sayfa.waitForSelector("[data-kamera-penceresi][data-durum='canli']", { timeout: 10_000 }).catch(() => {});
    denetle((await pencereDurumu(p.sayfa)) === "canli" && (await p.sayfa.evaluate(() => window.__kamera!.akislar.length)) === akisSayisi + 1, "sekmeye dönünce kamera yeniden açıldı");
    await goster(p.sayfa, URUNLER[2]);
    denetle((await satirSayisi(p.sayfa, URUNLER[2])) >= 1, "dönüşten sonra okutma sayıldı");
    // Sayfadan çıkış: Next'in bağlantısı (yumuşak geçiş), pencere açıkken; bileşen kalkar
    await p.sayfa.evaluate((yol) => (document.querySelector(`main a[href="${yol}"]`) as HTMLAnchorElement | null)?.click(), SAYIM_YOLU);
    await p.sayfa.waitForURL(/\/panel\/magaza\/sayim$/, { timeout: 15_000 });
    await bekle(() => akislarDurdu(p.sayfa), 5_000, "akış durmadı").catch(() => {});
    // Next önceki sayfayı gizli saklar (<Activity>): DOM kalabilir, ama açık modal pencere kalmamalı (yeni sayfa tıklanabilsin)
    await bekle(async () => !(await p.sayfa.evaluate(() => !!document.querySelector("dialog:modal"))), 5_000, "modal pencere kaldı").catch(() => {});
    denetle(await akislarDurdu(p.sayfa), "sayfadan çıkınca (sayfa gizlendi ya da kalktı) kamera akışı durdu");
    denetle(!(await p.sayfa.evaluate(() => !!document.querySelector("dialog:modal"))), "yeni sayfada açık kamera penceresi kalmadı (sayfa tıklanabilir)");
    // Sayımlar listesi akışla gelir: bağlantı çizilmeden tıklanmasın
    await p.sayfa.waitForSelector(`main a[href="${SAYIM_YOLU}/${sayim}"]`, { timeout: 15_000 });
    await p.sayfa.evaluate((yol) => (document.querySelector(`main a[href="${yol}"]`) as HTMLAnchorElement | null)?.click(), `${SAYIM_YOLU}/${sayim}`);
    await p.sayfa.waitForURL(/\/panel\/magaza\/sayim\/\d+$/, { timeout: 15_000 });
    await p.sayfa.waitForSelector("[data-kamera-dugmesi]", { timeout: 15_000 });
    await uyu(500);
    denetle((await p.sayfa.evaluate(() => !!document.querySelector("dialog:modal"))) === false && (await akislarDurdu(p.sayfa)), "sayıma geri dönünce kamera kendiliğinden açılmadı");

    // 3. Yumuşak geçişle gelinen sayfa: belge WebAssembly'ye izin vermiyor → bir kez yenilenir
    console.log("3. Sayımlar'dan yumuşak geçiş: sayfa bir kez yenilenir, kamera kendiliğinden açılır");
    const y = await oturumlu(personel, DOKUNMATIK(320, 640));
    const liste = await y.sayfa.goto(`${BASE}${SAYIM_YOLU}`, { waitUntil: "networkidle" });
    denetle(!/wasm-unsafe-eval/.test(liste?.headers()["content-security-policy"] ?? ""), "Sayımlar'ın başlığında WebAssembly izni yok");
    await y.sayfa.evaluate((yol) => (document.querySelector(`main a[href="${yol}"]`) as HTMLAnchorElement | null)?.click(), `${SAYIM_YOLU}/${sayim}`);
    await y.sayfa.waitForURL(/\/panel\/magaza\/sayim\/\d+$/, { timeout: 15_000 });
    await y.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
    const yeniden = y.sayfa.waitForEvent("load", { timeout: 20_000 }).then(
      () => true,
      () => false,
    );
    await y.sayfa.click("[data-kamera-dugmesi]");
    const yenilendi = await yeniden;
    denetle(yenilendi || yerel, `belge yeniden yüklendi${yerel ? " (yerel algılayıcı: gerekmez)" : ""}`);
    if (yenilendi) {
      // Yeniden yüklenen sayfada ses kilitli: pencere kendiliğinden açılır, kamera dokunuşla başlar (dokunuş sesi açar)
      await y.sayfa.waitForSelector("[data-kamera-penceresi][data-durum='dokunus']", { timeout: 30_000 }).catch(() => {});
      denetle((await pencereDurumu(y.sayfa)) === "dokunus" && (await y.sayfa.evaluate(() => window.__kamera!.istekler.length)) === 0, "pencere kendiliğinden açıldı, kamera dokunuşu bekliyor");
      await duzen(y.sayfa, "Kamerayı başlat 320 px");
      await y.sayfa.click("[data-kamera-baslat]");
    }
    await y.sayfa.waitForSelector("[data-kamera-penceresi][data-durum='canli']", { timeout: 30_000 }).catch(() => {});
    denetle((await pencereDurumu(y.sayfa)) === "canli", "kamera açıldı");
    const once = await satirSayisi(y.sayfa, URUNLER[1]);
    await goster(y.sayfa, URUNLER[1]);
    await y.sayfa.waitForFunction(([k, n]) => document.querySelectorAll(`[data-okutma-satiri="${k}"]`).length > Number(n), [URUNLER[1], once], { timeout: 10_000 }).catch(() => {});
    denetle((await satirSayisi(y.sayfa, URUNLER[1])) > once, "yenilenen sayfada okutma sayıldı");
    denetle((await y.sayfa.evaluate(() => window.__kamera!.ihlaller)).length === 0, "içerik güvenliği ihlali yok (izinsiz belgede WebAssembly istenmedi)");
    denetle(y.istekler.wasm.every((w) => w.status === 200 || w.status === 304), "WebAssembly isteği yalnız yenilenen belgeden");

    // 3b. Ağ kesik: pencerenin parçası ve WebAssembly inmezse
    console.log("3b. Ağ kesik: pencerenin parçası ya da WebAssembly inmezse sayfa yaşar, kamera bırakılır");
    const n = await oturumlu(personel, DOKUNMATIK(320, 640));
    await n.sayfa.goto(`${BASE}${SAYIM_YOLU}/${sayim}`, { waitUntil: "networkidle" });
    await n.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
    await n.sayfa.route(/\/_next\/static\/chunks\//, (r) => r.abort());
    await n.sayfa.click("[data-kamera-dugmesi]");
    await n.sayfa.waitForSelector("[data-kamera-penceresi][data-hata='yuklenemedi']", { timeout: 15_000 }).catch(() => {});
    denetle(await n.sayfa.evaluate(() => !!document.querySelector("[data-kamera-penceresi][data-hata='yuklenemedi']") && !!document.querySelector("[data-sayim-ekrani]")), "pencerenin parçası inmedi: sayım ekranı yerinde, pencerede 'yüklenemedi'");
    await duzen(n.sayfa, "Yüklenemedi 320 px");
    await n.sayfa.keyboard.press("Escape");
    await n.sayfa.waitForFunction(() => !document.querySelector("[data-kamera-penceresi]"), undefined, { timeout: 5_000 }).catch(() => {});
    denetle((await pencereDurumu(n.sayfa)) === null && (await n.sayfa.evaluate(() => !!document.querySelector("[data-sayim-ekrani]"))), "uyarı kapandı, sayım ekranı kullanılabilir");
    if (!yerel) {
      // Parça iner ama WebAssembly inmez; izin istemi 2,5 sn açık (getUserMedia geç döner)
      const w = await oturumlu(personel, DOKUNMATIK(320, 640));
      await w.sayfa.goto(`${BASE}${SAYIM_YOLU}/${sayim}`, { waitUntil: "networkidle" });
      await w.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
      await w.sayfa.route(/\.wasm(\?|$)/, (r) => r.abort());
      await w.sayfa.evaluate(() => void (window.__kamera!.gecikme = 2_500));
      await w.sayfa.click("[data-kamera-dugmesi]");
      await w.sayfa.waitForSelector("[data-kamera-penceresi][data-hata='yuklenemedi']", { timeout: 15_000 }).catch(() => {});
      await bekle(async () => (await w.sayfa.evaluate(() => window.__kamera!.akislar.length)) > 0, 10_000, "kamera akışı gelmedi").catch(() => {});
      await uyu(1_000);
      const d = await w.sayfa.evaluate(() => {
        const e = document.querySelector("[data-kamera-penceresi]");
        return { durum: e?.getAttribute("data-durum"), hata: e?.getAttribute("data-hata"), yeniden: !!e?.querySelector("[role=alert] button") };
      });
      denetle(d.durum === "hata" && d.hata === "yuklenemedi" && d.yeniden, `WebAssembly inmedi: pencere hatada ve "Yeniden dene"de kaldı (${JSON.stringify(d)})`);
      denetle((await w.sayfa.evaluate(() => window.__kamera!.akislar.length)) === 1 && (await akislarDurdu(w.sayfa)), "izin istemi açıkken gelen kamera akışı bırakıldı (ışık söner)");
    }

    // 4. Ürün bul, 768 px dokunmatik
    console.log("4. Ürün bul (768 px): okutulan ürünün kartı");
    const u = await oturumlu(personel, DOKUNMATIK(768, 1024));
    const ub = await u.sayfa.goto(`${BASE}${URUN_BUL_YOLU}`, { waitUntil: "networkidle" });
    denetle(/'wasm-unsafe-eval'/.test(ub?.headers()["content-security-policy"] ?? ""), "Ürün bul'un başlığında WebAssembly izni");
    await duzen(u.sayfa, "Ürün bul 768 px");
    await pencereyiAc(u.sayfa);
    await duzen(u.sayfa, "Kamera penceresi 768 px");
    await goster(u.sayfa, URUNLER[2]);
    await u.sayfa.keyboard.press("Escape");
    await u.sayfa.waitForSelector("[data-urun-karti]", { timeout: 10_000 }).catch(() => {});
    const kart = await u.sayfa.evaluate(() => document.querySelector("[data-urun-karti]")?.textContent ?? "");
    denetle(kart.includes("Table runner Blue"), "okutulan ürünün kartı ekranda");
    denetle(await akislarDurdu(u.sayfa), "kapanınca akış durdu");
    await ekran(u.sayfa, "urun-bul-768");

    // 5. Masaüstü 1280 px
    console.log("5. Masaüstü (1280 px)");
    const d = await oturumlu(personel, { viewport: { width: 1280, height: 900 }, locale: "en-GB" });
    await d.sayfa.goto(`${BASE}${SAYIM_YOLU}/${sayim}`, { waitUntil: "networkidle" });
    await d.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
    const yazi = await d.sayfa.evaluate(() => (document.querySelector("[data-kamera-dugmesi]") as HTMLElement | null)?.innerText.trim() ?? "");
    denetle(yazi === "Scan with camera", `düğme şubenin dilinde yazılı ("${yazi}")`);
    await duzen(d.sayfa, "Sayım 1280 px");
    await pencereyiAc(d.sayfa);
    await duzen(d.sayfa, "Kamera penceresi 1280 px");
    const onceD = await satirSayisi(d.sayfa, URUNLER[2]);
    await goster(d.sayfa, URUNLER[2]);
    await d.sayfa.waitForFunction(([k, n]) => document.querySelectorAll(`[data-okutma-satiri="${k}"]`).length > Number(n), [URUNLER[2], onceD], { timeout: 10_000 }).catch(() => {});
    denetle((await satirSayisi(d.sayfa, URUNLER[2])) > onceD, "masaüstünde okutma sayıldı");
    await ekran(d.sayfa, "kamera-1280");
    const metin = await d.sayfa.evaluate(() => document.querySelector("[data-kamera-penceresi]")?.textContent ?? "");
    denetle(!/[çğışöüÇĞİŞÖÜ]/.test(metin) && metin.includes("Close"), "pencere şubenin dilinde (İngilizce)");

    // 6. Kafe
    console.log("6. Kafe (Tuzla, 320 px): düğme, okuyucu ve WebAssembly yok");
    const t = await oturumlu(tuzla, DOKUNMATIK(320, 640));
    for (const yol of ["/panel", URUN_BUL_YOLU]) {
      const r = await t.sayfa.goto(`${BASE}${yol}`, { waitUntil: "networkidle" });
      const h = r?.headers()["content-security-policy"] ?? "";
      if (yol === "/panel") denetle(h.length > 0 && !/wasm/.test(h), "Tuzla'nın Genel bakış başlığında WebAssembly izni yok");
      else {
        // İzin yola bağlı (derlemede kurulur, şubeye bakmaz): kafede de bu adresin başlığında var; sayfa yalnız kapıyı gösterir
        denetle(/script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval';/.test(h), "Tuzla'nın Ürün bul adresinin başlığında WebAssembly izni var (yola bağlı; beklenen)");
        const kapi = await t.sayfa.evaluate(() => document.querySelector("main")?.textContent ?? "");
        denetle(kapi.includes("Bu şube kafe"), "Tuzla'da Ürün bul yalnız kapıyı gösterir (kod yüklenmez; aşağıda)");
      }
      denetle((await t.sayfa.evaluate(() => document.querySelectorAll("[data-kamera-dugmesi], [data-barkod-kutusu]").length)) === 0, `Tuzla ${yol}: kamera düğmesi ve okutma kutusu yok`);
    }
    denetle(t.istekler.wasm.length === 0, "Tuzla: WebAssembly istenmedi");
    denetle((await zxingBetikleri(t.sayfa, t.istekler.betikler)).length === 0, `Tuzla: okuyucunun kodu yüklenmedi (${t.istekler.betikler.length} betik)`);
    await duzen(t.sayfa, "Tuzla 320 px");
  } finally {
    for (const x of baglamlar) await x.close().catch(() => {});
    await tarayici.close();
    if (sunucu) await sunucuyuKapat(sunucu);
    await sql.end();
  }
  if (hatalar.length) {
    console.log(`\n${hatalar.length} denetim düştü:`);
    for (const h of hatalar) console.log(`  - ${h}`);
    process.exit(1);
  }
  console.log("\nBütün denetimler geçti.");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
