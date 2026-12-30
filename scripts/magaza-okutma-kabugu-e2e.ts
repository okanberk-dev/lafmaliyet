/**
 * Bağlantı yokken açılan okutma sayfasının gerçek tarayıcı denemesi (docs/MAGAZA-STOK.md §10 › Bağlantı yokken açılış). Panelin
 * derlenmiş hali kendi portunda ve kendi veritabanında açılır; sunucu deneme sırasında gerçekten durdurulup yeniden başlatılır.
 *
 * 1. İki dilde ve üç genişlikte (320, 390, 1280 px) mal kabul: başka telefon 3 adet okutmuş. Bağlantı varken 1 okutulur, bağlantı
 *    kesilince 1 daha, sayfa yenilenir: kabuk açılır, bekleyen okutma yerindedir, 2 daha okutulur, yeniden yenilenir. Belgenin toplamı
 *    ve Tamamla görünmez. Bağlantı gelince hepsi bir kez yazılır, toplam gelir, düğme tam sayfayı açar.
 * 2. Sunucu kapalıyken sayım: kamera penceresi ve WebAssembly okuyucusu depodan açılır, okutur. Depoda panelin sayfası, uç yanıtı ve
 *    ürün adı yoktur. O telefonda açılmamış belge nedenini yazar; liste sayfası açılmaz.
 * 3. Yeni sürüm: depodaki eski kabuk ve dosyası bağlantı varken açılınca değişir. İptal edilen belgenin bilgisi silinir.
 * 4. Bağlantı yokken oturum kapatılmış: bağlantı gelince düğme girişe götürür, depo silinir, bekleyen okutma telefonda kalır ve
 *    yeniden girilince yazılır. Mal kabulde dosyadan eklenmiş satır var: "yeniden okutmayın" uyarısı kabukta da durur. Bağlantı yokken
 *    basılan Çıkış çıkamaz ve sayfa açılmayı sürdürür; profil menüsündeki gerçek çıkış depoyu siler, sonra bağlantısız açılmaz.
 * 5. Sayfa göründü ama betikleri daha inmedi ya da çalışmadı (ilk açılış, yenileme, kabuk): o arada okutulan kaybolmaz, bir kez
 *    yazılır; okuyucunun iki biçimiyle (tuş olayları ve dize), Enter ve Tab son ekiyle, bir düğmeye dokunulmuşken ve sağlaması tutmayan
 *    ama katalogda olan kodla da.
 *
 *   createdb lm_kabuk_e2e
 *   DATABASE_URL=postgres://localhost/lm_kabuk_e2e npx tsx scripts/predeploy.ts
 *   DATABASE_URL=postgres://localhost/lm_kabuk_e2e npx next build
 *   NODE_PATH=<playwright'ın node_modules'ü> E2E_DATABASE_URL=postgres://localhost/lm_kabuk_e2e npx tsx scripts/magaza-okutma-kabugu-e2e.ts
 *
 * Seçenekler (ortam): E2E_PORT (3936), E2E_EKRAN (ekran görüntülerinin klasörü), E2E_YALNIZ (yalnız bu senaryolar, ör. "1,3"; yan yana
 * koşan iki deneme ayrı port ister). Playwright panelin bağımlılığı değil.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import postgres from "postgres";

import { KABUK_DEPOSU, KABUK_YOLU } from "../src/lib/perakende/okutma-kabugu";
import { okutmaKabuguMetin } from "../src/lib/perakende/okutma-kabugu-metin";
import { DOSYA_CIHAZ_ONEKI } from "../src/lib/perakende/sayim-onay";
import { yalnizBuAdres } from "../src/server/db/adres";
import { metinleOkut, tuslaOkut } from "./okuyucu-tuslari";
import { sahteKamera } from "./sahte-kamera";
import { isLocalDbUrl } from "./test-db";

const root = process.cwd();
const yukle = createRequire(join(root, "package.json"));
const DB_URL = process.env.E2E_DATABASE_URL?.trim() ?? "";
const PORT = Number(process.env.E2E_PORT ?? 3936);
const BASE = `http://localhost:${PORT}`;
const EKRAN = process.env.E2E_EKRAN?.trim() || null;
const YALNIZ = (process.env.E2E_YALNIZ ?? "").split(",").map(Number).filter(Boolean);
const kosulur = (senaryo: number) => !YALNIZ.length || YALNIZ.includes(senaryo);

interface Oge {
  boundingBox(): Promise<{ width: number; height: number } | null>;
  isVisible(): Promise<boolean>;
  evaluate<T>(f: (e: Element) => T): Promise<T>;
}
interface Sayfa {
  goto(url: string, o?: Record<string, unknown>): Promise<unknown>;
  reload(o?: Record<string, unknown>): Promise<unknown>;
  url(): string;
  evaluate<T, A = undefined>(f: (a: A) => T | Promise<T>, a?: A): Promise<T>;
  waitForFunction<A>(f: (a: A) => unknown, a?: A, o?: Record<string, unknown>): Promise<unknown>;
  waitForSelector(s: string, o?: Record<string, unknown>): Promise<unknown>;
  waitForURL(f: (u: URL) => boolean, o?: Record<string, unknown>): Promise<void>;
  click(s: string, o?: Record<string, unknown>): Promise<void>;
  context(): { newCDPSession(s: Sayfa): Promise<{ send(yontem: string, parametre?: Record<string, unknown>): Promise<unknown> }> };
  route(yol: string, f: (r: { continue(): Promise<void> }) => unknown): Promise<void>;
  screenshot(o: Record<string, unknown>): Promise<unknown>;
  addInitScript(s: string): Promise<void>;
  on(olay: "pageerror", f: (e: Error) => void): void;
  on(olay: "console", f: (m: { type(): string; text(): string }) => void): void;
  $$(s: string): Promise<Oge[]>;
}
interface Baglam {
  newPage(): Promise<Sayfa>;
  addCookies(c: Record<string, unknown>[]): Promise<void>;
  clearCookies(): Promise<void>;
  setOffline(v: boolean): Promise<void>;
  close(): Promise<void>;
}
interface Tarayici {
  newContext(o?: Record<string, unknown>): Promise<Baglam>;
  close(): Promise<void>;
}

const hatalar: string[] = [];
let gecen = 0;
function denetle(kosul: unknown, metin: string): void {
  if (kosul) gecen++;
  else hatalar.push(metin);
  console.log(`  ${kosul ? "✓" : "✗"} ${metin}`);
}
async function bekle(kosul: () => Promise<boolean>, ad: string, ms = 30_000): Promise<void> {
  const son = Date.now() + ms;
  while (Date.now() < son) {
    if (await kosul().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Beklenen olmadı: ${ad}`);
}
const metinOf = (s: Sayfa, secici: string) => s.evaluate((x) => document.querySelector(x)?.textContent ?? "", secici);
const varMi = (s: Sayfa, secici: string) => s.evaluate((x) => !!document.querySelector(x), secici);

/** Yatay taşma yok; görünür hedefler en az 44 px */
async function duzen(s: Sayfa, ad: string, alan: string, dokunmatik: boolean): Promise<void> {
  const tasma = await s.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  denetle(tasma <= 0, `${ad}: yatay taşma yok (${tasma})`);
  if (!dokunmatik) return;
  const kucuk: string[] = [];
  for (const o of await s.$$(["button", "a"].map((x) => `${alan} ${x}`).join(", "))) {
    if (!(await o.isVisible())) continue;
    const k = await o.boundingBox();
    if (k && k.width > 0 && (k.height < 43.5 || k.width < 43.5)) kucuk.push(`${await o.evaluate((e) => e.getAttribute("aria-label") ?? e.textContent?.trim().slice(0, 30) ?? e.tagName)} ${Math.round(k.width)}x${Math.round(k.height)}`);
  }
  denetle(!kucuk.length, `${ad}: hedefler en az 44 px${kucuk.length ? ` (küçük: ${kucuk.join(", ")})` : ""}`);
}
async function ekran(s: Sayfa, ad: string): Promise<void> {
  if (EKRAN) await s.screenshot({ path: join(EKRAN, `${ad}.png`), fullPage: true });
}

/** Depodaki adresler, belge bilgilerinin metni ve toplam boyut */
const depo = (s: Sayfa) =>
  s.evaluate(async (ad) => {
    if (!(await caches.has(ad))) return null;
    const c = await caches.open(ad);
    let boyut = 0;
    let kayitlar = "";
    const yollar: string[] = [];
    for (const r of await c.keys()) {
      const yol = new URL(r.url).pathname;
      yollar.push(yol);
      const metin = await (await c.match(r))!.clone().blob();
      boyut += metin.size;
      if (yol.startsWith("/__okutma/")) kayitlar += await metin.text();
    }
    // Sorunun kendisi, tam o sırada silinen depoyu boş olarak yeniden açar
    if (!yollar.length) return null;
    return { yollar, boyut, kayitlar };
  }, KABUK_DEPOSU);

async function main() {
  if (!isLocalDbUrl(DB_URL)) {
    console.error("E2E_DATABASE_URL bu bilgisayardaki, göçleri uygulanmış bir Postgres olmalı: deneme şube, kişi ve ürün yazar.");
    process.exit(2);
  }
  type Playwright = { chromium: { launch(o?: Record<string, unknown>): Promise<Tarayici> } };
  let pw: Playwright | null = null;
  for (const y of [yukle, ...(process.env.NODE_PATH ?? "").split(":").filter(Boolean).map((d) => createRequire(join(d, "x.js")))])
    for (const ad of ["playwright", "playwright-core"]) {
      try {
        pw ??= y(ad) as Playwright;
      } catch {
        // sonraki
      }
    }
  if (!pw) {
    console.error("Playwright bulunamadı: NODE_PATH'e Playwright'ın kurulu olduğu node_modules'ü verin.");
    process.exit(2);
  }
  if (EKRAN) mkdirSync(EKRAN, { recursive: true });

  const AUTH_SECRET = randomBytes(36).toString("base64url");
  Object.assign(process.env, { AUTH_SECRET, NODE_ENV: "production", ...yalnizBuAdres(DB_URL) });
  const req = createRequire(join(root, "scripts/x.js"));
  const sOnly = req.resolve("server-only");
  req.cache[sOnly] = { id: sOnly, filename: sOnly, loaded: true, exports: {} } as unknown as NodeJS.Module;
  const session = (await import("../src/server/auth/session")) as typeof import("../src/server/auth/session");
  const b = await import("../src/server/perakende/stok-belgesi");
  const k = await import("../src/server/perakende/katalog");
  const sql = postgres(DB_URL, { max: 2, onnotice: () => {} });

  type Kisi = { id: number; name: string; role: "admin" | "manager" | "staff"; branchId: string | null; sv: number };
  const kisi = async (name: string, role: Kisi["role"], branchId: string | null): Promise<Kisi> => {
    const [r] = await sql<{ id: number; session_version: number }[]>`INSERT INTO users (name, email, role, branch_id, password_hash) VALUES (${name}, ${`${randomUUID()}@ornek.test`}, ${role}, ${branchId}, 'x') RETURNING id, session_version`;
    return { id: r.id, name, role, branchId, sv: r.session_version };
  };
  const yonetici = await kisi("Asıl", "admin", null);
  const HAVLU = "8680000000013";
  const TEPSI = "8680000000044";
  const magaza = async (dil: "tr" | "en") => {
    const id = `e2e-kabuk-${dil}-${randomBytes(3).toString("hex")}`;
    await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order, country, currency, business_type, sector, locale, features)
              VALUES (${id}, ${dil === "en" ? "Kilimani E2E" : "Deneme mağaza"}, 'fiziksel', 'asilpos', true, 60, ${dil === "en" ? "KE" : "TR"}, ${dil === "en" ? "KES" : "TRY"}, 'perakende', 'ev_yasam', ${dil}, ${sql.array(["barkod", "varyant", "stok", "malkabul", "sayim"])})`;
    const ad = dil === "en" ? "Cotton Bath Towel" : "Pamuklu Banyo Havlusu";
    for (const [urunAdi, barkod] of [[ad, HAVLU], [dil === "en" ? "Serving Tray" : "Servis Tepsisi", TEPSI]]) await k.urunOlustur(yonetici, id, { ad: urunAdi, barkod, fiyat: 1_000_00, nitelikler: [] });
    return { id, dil, ad, personel: await kisi(dil === "en" ? "Otieno" : "Mehmet", "staff", id), oteki: await kisi("Kamau", "staff", id), mudur: await kisi("Wanjiru", "manager", id) };
  };
  type Magaza = Awaited<ReturnType<typeof magaza>>;
  const okut = (kim: Kisi, belge: number, kod: string, n: number) =>
    b.okutmalariYaz(kim, belge, { cihaz: `telefon-${kim.id}`, cihazAdi: null, gonderim: new Date().toISOString(), olaylar: Array.from({ length: n }, () => ({ id: randomUUID(), zaman: new Date().toISOString(), adet: 1, barkod: kod })) });
  const malKabul = async (m: Magaza, no: string) => (await b.belgeAc(m.personel, m.id, { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: no, tedarikciAdi: "Örnek" })).id;
  const satir = async (belge: number) => (await sql<{ n: number; adet: number }[]>`SELECT count(*)::int AS n, coalesce(sum(adet), 0)::int AS adet FROM magaza_stok_okutmalari WHERE belge_id = ${belge}`)[0];

  let sunucu: ChildProcess | null = null;
  const baslat = async () => {
    sunucu = spawn(process.execPath, [join(root, "node_modules/next/dist/bin/next"), "start", "-p", String(PORT)], {
      cwd: root,
      env: { ...process.env, ...yalnizBuAdres(DB_URL), AUTH_SECRET, ADMIN_2FA_OPTIONAL: "1", NODE_ENV: "production", PORT: String(PORT) },
      stdio: ["ignore", "ignore", "pipe"],
    });
    sunucu.stderr?.on("data", (d: Buffer) => /error/i.test(d.toString()) && process.stderr.write(`  [sunucu] ${d.toString().slice(0, 400)}`));
    await bekle(async () => (await fetch(`${BASE}/giris`)).ok, "sunucu açılmadı", 60_000);
  };
  const durdur = async () => {
    const p = sunucu;
    if (!p || p.exitCode !== null) return;
    await new Promise<void>((r) => {
      p.once("exit", () => r());
      p.kill("SIGKILL");
    });
  };

  const tarayici = await pw.chromium.launch();
  const girisYap = async (baglam: Baglam, kim: Kisi) => {
    const guvenli = session.SESSION_COOKIE.startsWith("__Host-");
    await baglam.addCookies([{ name: session.SESSION_COOKIE, value: await session.signSession({ sub: String(kim.id), name: kim.name, role: kim.role, sv: kim.sv }), url: guvenli ? BASE.replace(/^http:/, "https:") : BASE, httpOnly: true, secure: guvenli, sameSite: "Lax" }]);
  };
  const oturumlu = async (kim: Kisi, w: number, dil: string) => {
    const telefon = w < 768;
    const baglam = await tarayici.newContext({ viewport: { width: w, height: telefon ? 720 : 900 }, deviceScaleFactor: 2, locale: dil === "en" ? "en-GB" : "tr-TR", ...(telefon ? { isMobile: true, hasTouch: true } : {}) });
    await girisYap(baglam, kim);
    const s = await baglam.newPage();
    s.on("pageerror", (e) => hatalar.push(`sayfa hatası (${kim.name}): ${e.message}`));
    // Hidrasyon uyarısı ve engellenen kaynak konsola düşer; bağlantı hatası beklenir
    s.on("console", (x) => x.type() === "error" && !/net::ERR|Failed to load resource|Failed to fetch/.test(x.text()) && hatalar.push(`konsol (${kim.name}): ${x.text().slice(0, 300)}`));
    await s.addInitScript(`var __name = (f) => f; window.__yerelKalsin = false; (${sahteKamera.toString()})();`);
    return { s, baglam };
  };
  const okuyucu = tuslaOkut;
  const bekleyen = (s: Sayfa) => s.evaluate(() => document.querySelector("[data-kuyruk]")?.getAttribute("data-bekleyen"));
  const HAZIR = "[data-sayim-ekrani][data-sozluk='hazir']";
  /** Bağlantı varken açılır, kabuk telefona inene kadar beklenir */
  const ac = async (s: Sayfa, yol: string) => {
    await s.goto(`${BASE}${yol}`);
    await s.waitForSelector(HAZIR, { timeout: 30_000 });
    await bekle(async () => !!(await depo(s))?.yollar.includes(KABUK_YOLU), "kabuk telefona inmedi");
    await bekle(() => s.evaluate(async () => !!(await navigator.serviceWorker.getRegistration("/panel/magaza/"))?.active), "işçi etkin olmadı");
  };
  const kabukta = async (s: Sayfa) => {
    await s.waitForSelector(`[data-okutma-kabugu] ${HAZIR}`, { timeout: 30_000 });
    return s.evaluate(() => location.pathname);
  };
  const acilmaz = (s: Sayfa, yol: string) => s.goto(`${BASE}${yol}`).then(() => false, () => true);

  try {
    await baslat();
    const magazalar = { en: await magaza("en"), tr: await magaza("tr") };

    for (const dil of ["en", "tr"] as const) {
      if (!kosulur(1)) break;
      const m = magazalar[dil];
      const km = okutmaKabuguMetin(dil);
      for (const w of [320, 390, 1280]) {
        console.log(`1. Mal kabul, ${dil}, ${w} px`);
        const belge = await malKabul(m, `INV-${w}`);
        await okut(m.oteki, belge, TEPSI, 3);
        const { s, baglam } = await oturumlu(m.personel, w, dil);
        const yol = `/panel/magaza/mal-kabul/${belge}`;
        await ac(s, yol);
        await okuyucu(s, HAVLU);
        await bekle(async () => (await satir(belge)).n === 4, "bağlantı varken okutma yazılmadı");
        await baglam.setOffline(true);
        await okuyucu(s, HAVLU);
        await bekle(async () => (await bekleyen(s)) === "1", "okutma kuyruğa girmedi");
        await s.reload();
        denetle((await kabukta(s)) === yol, "bağlantı yokken yenilenen sayfa açıldı, adres belgenin");
        denetle((await metinOf(s, "[data-kabuk-notu='yok']")).includes(km.cevrimdisi), "bağlantı olmadığı ve okutmaya devam edilebileceği yazıyor");
        denetle((await bekleyen(s)) === "1", "bekleyen okutma yerinde");
        await okuyucu(s, HAVLU);
        await okuyucu(s, TEPSI);
        await bekle(async () => (await bekleyen(s)) === "3", "kabukta okutulan kuyruğa girmedi");
        denetle((await metinOf(s, "[data-son-okutmalar] li:first-child")).includes(km.buTelefonda(1)), `adet yalnız bu telefonunki: ${km.buTelefonda(1)}`);
        denetle((await metinOf(s, "[data-son-okutmalar]")).includes(m.ad), "ürünün adı bağlantı yokken de yazıyor");
        denetle(!(await varMi(s, "[data-ilerleme-adet]")) && !(await varMi(s, "[data-sayilanlar]")) && !(await varMi(s, "[data-urunu-duzelt]")), "bilinmeyen toplam ve bağlantı isteyen Ürünü düzelt yok");
        await duzen(s, `Kabuk ${dil} ${w}`, "[data-okutma-kabugu]", w < 768);
        await ekran(s, `kabuk-${dil}-${w}`);
        await s.reload();
        await kabukta(s);
        denetle((await bekleyen(s)) === "3", "ikinci yenilemede üç okutma da yerinde");
        denetle((await satir(belge)).n === 4, "bağlantı yokken sunucuya bir şey yazılmadı");
        await baglam.setOffline(false);
        await s.waitForSelector("[data-kabuk-notu='geldi']", { timeout: 30_000 });
        await s.waitForSelector("[data-ilerleme-adet]", { timeout: 30_000 });
        await bekle(async () => (await bekleyen(s)) === "0", "kuyruk boşalmadı");
        const son = await satir(belge);
        denetle(son.n === 7 && son.adet === 7, `hepsi bir kez yazıldı (${son.n})`);
        await bekle(async () => (await metinOf(s, "[data-ilerleme-adet]")) === "7", "belgenin toplamı gelmedi");
        denetle(await varMi(s, "[data-okutma-kabugu]"), "sayfa okuturken kendiliğinden yenilenmedi");
        await okuyucu(s, TEPSI);
        await bekle(async () => (await satir(belge)).n === 8, "bağlantı gelince kabuktan okutma yazılmadı");
        await duzen(s, `Bağlantı geldi ${dil} ${w}`, "[data-okutma-kabugu]", w < 768);
        await ekran(s, `geldi-${dil}-${w}`);
        await s.click("[data-kabuk-notu='geldi'] button");
        await s.waitForFunction(() => !document.querySelector("[data-okutma-kabugu]") && !!document.querySelector("[data-sayim-ekrani]"), undefined, { timeout: 30_000 });
        denetle((await s.evaluate(() => location.pathname)) === yol && !(await varMi(s, "[data-kabuk-notu]")), "düğme belgenin tam sayfasını açtı");
        await baglam.close();
      }
    }

    const m = magazalar.en;
    const km = okutmaKabuguMetin("en");
    if (kosulur(2)) {
      console.log("2. Sayım, sunucu kapalı, kamera (390 px)");
      const { id: belge } = await b.belgeAc(m.personel, m.id, { tur: "sayim", kapsam: "tam" });
      const { s, baglam } = await oturumlu(m.personel, 390, "en");
      const yol = `/panel/magaza/sayim/${belge}`;
      await ac(s, yol);
      const d = (await depo(s))!;
      const izinli = /^(\/okutma-kabugu|\/_next\/static\/.+|\/barkod\/zxing_reader-[\d.]+\.wasm|\/__okutma\/\d+)$/;
      denetle(d.yollar.every((x) => izinli.test(x)), `depoda yalnız kabuk, dosyaları ve belge bilgisi: ${d.yollar.filter((x) => !izinli.test(x)).join(", ") || "başka adres yok"}`);
      denetle(d.yollar.some((x) => x.endsWith(".wasm")), "tarayıcının kendi algılayıcısı yok: kameranın okuyucusu saklandı");
      denetle(!d.kayitlar.includes(m.ad) && !d.kayitlar.includes(m.personel.name) && !d.kayitlar.includes(HAVLU), `belge bilgisinde ürün, barkod ve kişi adı yok: ${d.kayitlar}`);
      console.log(`  (depo ${d.yollar.length} dosya, ${(d.boyut / 1024 / 1024).toFixed(2)} MB)`);
      await durdur();
      await s.reload();
      denetle((await kabukta(s)) === yol, "sunucu kapalıyken sayım sayfası açıldı");
      await s.click("[data-kamera-dugmesi]");
      await s.waitForSelector("[data-kamera-penceresi][data-durum='canli']", { timeout: 30_000 });
      await s.evaluate((kod) => void (window.__kamera!.kod = kod), HAVLU);
      await s.waitForSelector("[data-kamera-satiri]", { timeout: 30_000 });
      const kameraSatiri = await metinOf(s, "[data-kamera-satiri]");
      denetle(kameraSatiri.includes(m.ad) && kameraSatiri.includes(km.buTelefonda(1)), "kamera bağlantı yokken açıldı ve okuttu");
      await ekran(s, "kamera-390");
      await s.evaluate(() => void (window.__kamera!.kod = null));
      await s.goto(`${BASE}/panel/magaza/sayim/999999`);
      await s.waitForSelector("[data-kabuk-bilgisi-yok]", { timeout: 15_000 });
      denetle((await metinOf(s, "[data-kabuk-bilgisi-yok]")).includes(km.yok), "bu telefonda açılmamış belge nedenini yazıyor");
      await duzen(s, "Bilgisi olmayan belge 390", "[data-okutma-kabugu]", true);
      await ekran(s, "bilgi-yok-390");
      // Ayrı sekmede: tarayıcının hata sayfası sonraki geçişi keserdi
      denetle(await acilmaz(await baglam.newPage(), "/panel/magaza/sayim"), "sayımlar listesi bağlantı ister");
      await s.goto(`${BASE}${yol}`);
      await kabukta(s);
      denetle((await bekleyen(s)) === "1", "kamerayla okutulan telefonda bekliyor");
      await baslat();
      await s.waitForSelector("[data-kabuk-notu='geldi']", { timeout: 60_000 });
      await bekle(async () => (await satir(belge)).adet === 1, "sunucu gelince okutma yazılmadı");
      denetle(true, "sunucu gelince okutma kendiliğinden yazıldı");
      await b.belgeyiIptalEt(m.mudur, belge, "Deneme bitti");
      await baglam.close();
    }

    if (kosulur(3)) {
      console.log("3. Yeni sürüm ve biten belge (390 px)");
      const belge = await malKabul(m, "INV-3");
      const { s, baglam } = await oturumlu(m.personel, 390, "en");
      const yol = `/panel/magaza/mal-kabul/${belge}`;
      await ac(s, yol);
      const once = (await depo(s))!.yollar;
      await s.evaluate(async (ad) => {
        const c = await caches.open(ad);
        await c.put("/okutma-kabugu", new Response("<!doctype html><p id=eski>eski sürüm", { headers: { "Content-Type": "text/html" } }));
        await c.put("/_next/static/chunks/eski-surum.js", new Response("0"));
      }, KABUK_DEPOSU);
      await baglam.setOffline(true);
      await s.goto(`${BASE}${yol}`);
      denetle(await varMi(s, "#eski"), "bağlantı yokken önceki sürümün kabuğu açılıyor");
      await baglam.setOffline(false);
      await s.goto(`${BASE}${yol}`);
      await s.waitForSelector(HAZIR, { timeout: 30_000 });
      await bekle(async () => !(await depo(s))!.yollar.includes("/_next/static/chunks/eski-surum.js"), "yeni sürüm kabuğu değiştirmedi");
      denetle(JSON.stringify((await depo(s))!.yollar.toSorted()) === JSON.stringify(once.toSorted()), "yeni sürümün dosyaları yerinde, eskisi silindi, belge bilgisi kaldı");
      await baglam.setOffline(true);
      await s.goto(`${BASE}${yol}`);
      await kabukta(s);
      denetle(true, "bağlantı yokken yeni sürüm açılıyor");
      await baglam.setOffline(false);
      await b.belgeyiIptalEt(m.mudur, belge, "Deneme bitti");
      await s.goto(`${BASE}${yol}`);
      await bekle(async () => !(await depo(s))!.yollar.includes(`/__okutma/${belge}`), "kapanan belgenin bilgisi silinmedi");
      denetle(true, "okutmaya kapanan belgenin bilgisi telefondan silindi");
      await baglam.close();
    }

    if (kosulur(4)) {
      console.log("4. Kapanan oturum ve çıkış (1280 px)");
      const belge = await malKabul(m, "INV-4");
      await okut(m.oteki, belge, TEPSI, 2);
      await sql`UPDATE magaza_stok_okutmalari SET cihaz = ${`${DOSYA_CIHAZ_ONEKI}${randomBytes(8).toString("hex")}`} WHERE belge_id = ${belge}`;
      const { s, baglam } = await oturumlu(m.personel, 1280, "en");
      const yol = `/panel/magaza/mal-kabul/${belge}`;
      await ac(s, yol);
      await baglam.setOffline(true);
      await s.goto(`${BASE}${yol}`);
      await kabukta(s);
      denetle(await varMi(s, "[data-mal-kabul-dosya-uyarisi]"), "dosyadan eklenen satırların uyarısı bağlantı yokken de duruyor");
      await ekran(s, "dosya-uyarisi-1280");
      await okuyucu(s, HAVLU);
      await bekle(async () => (await bekleyen(s)) === "1", "okutma kuyruğa girmedi");
      await baglam.clearCookies();
      await baglam.setOffline(false);
      await s.waitForSelector("[data-kabuk-notu='geldi']", { timeout: 30_000 });
      await s.click("[data-kabuk-notu='geldi'] button");
      await s.waitForURL((u) => u.pathname === "/giris", { timeout: 30_000 });
      await bekle(async () => (await depo(s)) === null, "giriş sayfası depoyu silmedi");
      denetle((await satir(belge)).n === 2, "oturum kapanmışken düğme girişe götürdü, depo silindi, okutma yazılmadı");
      await girisYap(baglam, m.personel);
      await ac(s, yol);
      await bekle(async () => (await satir(belge)).n === 3, "yeniden girilince okutma yazılmadı");
      denetle(true, "aynı kişi yeniden girince telefonda bekleyen okutma yazıldı");
      const cik = async () => {
        await s.click("button[aria-haspopup='menu']:has-text('Otieno')");
        await s.click("[role='menuitem']:has-text('Sign out')");
      };
      await baglam.setOffline(true);
      await cik();
      await s.waitForSelector("[data-sonner-toast]", { timeout: 30_000 });
      await s.goto(`${BASE}${yol}`);
      denetle((await kabukta(s)) === yol, "bağlantı yokken basılan Çıkış çıkamadı, okutma sayfası açılmayı sürdürüyor");
      await baglam.setOffline(false);
      await s.goto(`${BASE}${yol}`);
      await s.waitForSelector(HAZIR, { timeout: 30_000 });
      await cik();
      await s.waitForURL((u) => u.pathname === "/giris", { timeout: 30_000 });
      await bekle(async () => (await depo(s)) === null, "çıkış depoyu silmedi");
      await baglam.setOffline(true);
      denetle(await acilmaz(s, yol), "çıkıştan sonra okutma sayfası bağlantı yokken açılmıyor");
      await baglam.close();
    }

    if (kosulur(5)) {
      console.log("5. Sayfa hazır olmadan okutma (390 px)");
      const kutuDegeri = (s: Sayfa) => s.evaluate(() => document.querySelector<HTMLInputElement>("[data-barkod-kutusu]")?.value);
      // Sağlaması tutmayan stok kodu: sözlük okununca tanınır
      const BOZUK = "8680000000091";
      await k.urunOlustur(yonetici, m.id, { ad: "Bath Mat", sku: BOZUK, fiyat: 1_000_00, nitelikler: [] });
      for (const [ad, okuyan, sonek] of [["tuşla", tuslaOkut, "Enter"], ["tuşla", tuslaOkut, "Tab"], ["dizeyle", metinleOkut, "Enter"], ["dizeyle", metinleOkut, "Tab"]] as const) {
        const okut = (s: Sayfa, kod: string) => okuyan(s, kod, sonek);
        const belge = await malKabul(m, `INV-5-${ad}-${sonek}`);
        const { s, baglam } = await oturumlu(m.personel, 390, "en");
        const yol = `/panel/magaza/mal-kabul/${belge}`;
        let birak = () => {};
        const tut = new Promise<void>((r) => (birak = r));
        await s.route("**/_next/static/**/*.js", async (r) => {
          await tut;
          await r.continue();
        });
        await s.goto(`${BASE}${yol}`, { waitUntil: "commit" });
        await s.waitForSelector("[data-barkod-kutusu]", { state: "visible", timeout: 30_000 });
        await okut(s, HAVLU);
        await okut(s, HAVLU);
        await s.click("[data-sayim-ekrani] button:not([disabled])");
        await okut(s, TEPSI);
        await okut(s, BOZUK);
        birak();
        await s.waitForSelector(HAZIR, { timeout: 30_000 });
        await bekle(async () => (await satir(belge)).n >= 4, "betikler inmeden okutulan yazılmadı").catch(() => {});
        await okut(s, TEPSI);
        await bekle(async () => (await satir(belge)).n >= 5, "betikler inince okutulan yazılmadı").catch(() => {});
        const yazilan = (await sql<{ barkod: string }[]>`SELECT barkod FROM magaza_stok_okutmalari WHERE belge_id = ${belge} ORDER BY barkod`).map((x) => x.barkod);
        denetle(yazilan.join() === [HAVLU, HAVLU, TEPSI, TEPSI, BOZUK].join(), `ilk açılışta betikler inmeden ${ad} (${sonek}) okutulan dört okutma da bir kez yazıldı (${yazilan.join(", ")})`);
        denetle((await kutuDegeri(s)) === "", "kutuda barkod kalmadı");
        await baglam.close();
      }

      // Telefonun hızında: betikler hazır, sayfa daha dinlemiyor
      const belge = await malKabul(m, "INV-5");
      const kabuktaki = await malKabul(m, "INV-5-kabuk");
      const { s, baglam } = await oturumlu(m.personel, 390, "en");
      await ac(s, `/panel/magaza/mal-kabul/${kabuktaki}`);
      await ac(s, `/panel/magaza/mal-kabul/${belge}`);
      await (await s.context().newCDPSession(s)).send("Emulation.setCPUThrottlingRate", { rate: 6 });
      await s.reload({ waitUntil: "commit" });
      await s.waitForSelector("[data-barkod-kutusu]", { state: "visible", timeout: 30_000 });
      await okuyucu(s, HAVLU);
      await bekle(async () => (await satir(belge)).n >= 1, "yenilenen sayfada hemen okutulan yazılmadı").catch(() => {});
      denetle((await satir(belge)).n === 1, `yenilenen sayfada hemen okutulan bir kez yazıldı (${(await satir(belge)).n})`);
      await baglam.setOffline(true);
      await s.goto(`${BASE}/panel/magaza/mal-kabul/${kabuktaki}`, { waitUntil: "commit" });
      await s.waitForSelector("[data-okutma-kabugu]", { state: "visible", timeout: 30_000 });
      await okuyucu(s, HAVLU);
      await okuyucu(s, TEPSI);
      await kabukta(s);
      await bekle(async () => (await bekleyen(s)) === "2", "kabuk açılırken okutulan kuyruğa girmedi").catch(() => {});
      denetle((await bekleyen(s)) === "2", `kabuk açılırken okutulan iki okutma telefonda bekliyor (${await bekleyen(s)})`);
      await baglam.setOffline(false);
      await bekle(async () => (await satir(kabuktaki)).n >= 2, "bağlantı gelince yazılmadı").catch(() => {});
      const son = await satir(kabuktaki);
      denetle(son.n === 2 && son.adet === 2 && (await kutuDegeri(s)) === "", `bağlantı gelince ikisi de bir kez yazıldı, kutu boş (${son.n})`);
      await baglam.close();
    }
  } finally {
    await tarayici.close();
    await durdur();
    await sql.end();
  }
  console.log(hatalar.length ? `\n${hatalar.length} hata:\n${hatalar.map((x) => `  - ${x}`).join("\n")}` : `\n${gecen} denetimin hepsi geçti`);
  process.exit(hatalar.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  if (hatalar.length) console.error(hatalar.join("\n"));
  process.exit(1);
});
