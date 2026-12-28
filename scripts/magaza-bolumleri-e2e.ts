/**
 * Sayımda bölüm seçiminin ve Mağaza'nın bölüm sayımının gerçek tarayıcı denemesi (docs/MAGAZA-STOK.md §16 › Bölüm adları,
 * Mağaza'nın bölümleri). Deponun bölüm sayımının ayrıntıları magaza-bolum-sayimi-e2e.ts'tedir; kasa burada da zamanlı benzetimle
 * öykünülür (tests/helpers/zamanli-kasa.ts).
 *
 * 1. Bölümü olmayan mağazada personel (390 px): bölüm sayımı seçili gelir, üç hazır bölüm durur, ad yazılacak kutu yoktur; seçilmeyen
 *    öneri kaydedilmez.
 * 2. Sayarken: bağlantı kesikken eklenen bölüm hemen şimdiki bölüm olur, okutmalar bağlantı gelince o bölüme yazılır. Liste açıkken
 *    okutulan barkod yazılmaz. Kamera penceresinde de bölüm listeden eklenir, gösterilen kod ona yazılır.
 * 3. Yetkili (1280 px) bölümler sayfasında adı değiştirir; okutmalar aynı bölümde kalır, telefonda yeni ad görünür, numarası bir daha verilmez.
 * 4. Onay bölüm bölüm adedi ve toplamı yazar. Satıştan sonra Stok özeti çıkanı bölümü bilinmeyen diye yazar, "Bölümsüz" yazmaz.
 * 5. Yalnız bir bölüm yeniden sayılır: öbürleri olduğu gibi kalır, satılan yeniden düşülmez. Açık sayım varken listede yenisinin neden
 *    açılamadığı yazar; sayanın listesinde adet yoktur.
 * 6. Mağazanın bölümleri sayfası (320 ve 1280 px): ekle, adını değiştir, arşivle, geri al, "Bu bölümü say".
 * 7. Yakında tam sayılmış mağazada tam sayım seçilince uyarı ve bölüm sayımına geçiş.
 * 8. Türkçe mağaza, koyu görünüm: Mağaza'nın iki bölümü ve onayı.
 * 9. Bölümü olmayan iç depo (320 px, Türkçe): 1. bölüm 5, sonra 2. bölüm 4: toplam 9; 2. bölüm yeniden 3: toplam 8.
 * 10. Bölümü olmayan iç depoya mal kabul: aynı seçim, okutmalar seçilen bölüme yazılır.
 * Bölümler sayfasında ad yazılırken okutulan kod ada girmez, yazılan kalır. Sunucu canlıdaki gibi UTC'de çalışır, saatler mağazanınkidir.
 * Her ekranda yatay taşma yok, bölüm listesinin her düğmesi 320 pikselde ulaşılır, düğmeler en az 44 px; İngilizce mağazada Türkçe harf yok. Türkçe mağazada aynı ekranlar koyu görünümde.
 *
 *   E2E_DATABASE_URL=postgres://localhost/lm_bolum_e2e npx tsx scripts/magaza-bolumleri-e2e.ts
 *
 * Seçenekler (ortam): E2E_PORT (3936), E2E_EKRAN (ekran görüntülerinin klasörü; verilmezse alınmaz), E2E_GELISTIRME=1 (derleme yerine
 * `next dev`), Playwright projede yoksa NODE_PATH'ten alınır.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import postgres from "postgres";

import { sahteKamera } from "./sahte-kamera";
import { isLocalDbUrl } from "./test-db";
import { yalnizBuAdres } from "../src/server/db/adres";

const root = process.cwd();
const yukle = createRequire(join(root, "package.json"));
const DB_URL = process.env.E2E_DATABASE_URL?.trim() ?? "";
const PORT = Number(process.env.E2E_PORT ?? 3936);
const BASE = `http://localhost:${PORT}`;
const EKRAN = process.env.E2E_EKRAN?.trim() || null;
const GELISTIRME = process.env.E2E_GELISTIRME === "1";
/** Geliştirmede sayfa ilk açılışta derlenir */
const SURE = GELISTIRME ? 180_000 : 20_000;
const SUBE = "e2e-magbol";
const SUBE_TR = "e2e-magbol-tr";
const EPOSTALAR = ["e2e-magbol-mudur@ornek.test", "e2e-magbol-p1@ornek.test", "e2e-magbol-tr@ornek.test"];
const SAYIM = "/panel/magaza/sayim";
const BOLUMLER = "/panel/magaza/bolumler";
const OZET = "/panel/magaza/stok";

interface Oge {
  boundingBox(): Promise<{ width: number; height: number } | null>;
  isVisible(): Promise<boolean>;
  evaluate<T>(f: (e: Element) => T): Promise<T>;
}
interface Sayfa {
  goto(url: string, o?: Record<string, unknown>): Promise<unknown>;
  url(): string;
  evaluate<T, A = undefined>(f: (a: A) => T | Promise<T>, a?: A): Promise<T>;
  waitForFunction<A>(f: (a: A) => unknown, a?: A, o?: Record<string, unknown>): Promise<unknown>;
  waitForURL(re: RegExp, o?: Record<string, unknown>): Promise<void>;
  waitForSelector(s: string, o?: Record<string, unknown>): Promise<unknown>;
  click(s: string, o?: Record<string, unknown>): Promise<void>;
  fill(s: string, v: string): Promise<void>;
  selectOption(s: string, v: string): Promise<unknown>;
  inputValue(s: string): Promise<string>;
  isDisabled(s: string): Promise<boolean>;
  isChecked(s: string): Promise<boolean>;
  keyboard: { type(t: string, o?: { delay?: number }): Promise<void>; press(k: string): Promise<void> };
  screenshot(o: Record<string, unknown>): Promise<unknown>;
  addInitScript(betik: string): Promise<void>;
  setDefaultTimeout(ms: number): void;
  on(olay: "pageerror", f: (e: Error) => void): void;
  on(olay: "console", f: (k: { text(): string }) => void): void;
  $$(s: string): Promise<Oge[]>;
}
interface Baglam {
  newPage(): Promise<Sayfa>;
  addCookies(c: Record<string, unknown>[]): Promise<void>;
  setOffline(v: boolean): Promise<void>;
  close(): Promise<void>;
}
interface Tarayici {
  newContext(o?: Record<string, unknown>): Promise<Baglam>;
  close(): Promise<void>;
  version(): string;
}
interface Kisi {
  id: number;
  name: string;
  role: "manager" | "staff";
  branchId: string;
  sv: number;
}

const hatalar: string[] = [];
function denetle(kosul: unknown, metin: string): void {
  console.log(`  ${kosul ? "✓" : "✗"} ${metin}`);
  if (!kosul) hatalar.push(metin);
}
function ean13(govde12: string): string {
  let t = 0;
  for (let i = 0; i < 12; i++) t += Number(govde12[i]) * (i % 2 ? 3 : 1);
  return govde12 + String((10 - (t % 10)) % 10);
}
const kodOf = (i: number) => ean13(`628${String(700 + i).padStart(9, "0")}`);
const URUNLER = ["Bath Towel Grey", "Glass Jar", "Table Runner Linen"];

async function bekle(kosul: () => Promise<boolean>, ms: number, ad: string): Promise<void> {
  const son = Date.now() + ms;
  while (Date.now() < son) {
    if (await kosul().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Beklenen olmadı: ${ad}`);
}

async function hazirla(sql: postgres.Sql) {
  for (const sube of [SUBE, SUBE_TR]) {
    const belgeler = sql`SELECT id FROM magaza_stok_belgeleri WHERE branch_id = ${sube}`;
    await sql`DELETE FROM magaza_stok_bolum_hareketleri WHERE branch_id = ${sube}`;
    await sql`DELETE FROM magaza_stok_cihazlari WHERE belge_id IN (${belgeler})`;
    await sql`DELETE FROM magaza_stok_belge_satirlari WHERE belge_id IN (${belgeler})`;
    await sql`DELETE FROM magaza_stok_okutmalari WHERE belge_id IN (${belgeler})`;
    await sql`DELETE FROM magaza_stok_raf_kayitlari WHERE branch_id = ${sube}`;
    await sql`DELETE FROM magaza_stok_belgeleri WHERE branch_id = ${sube}`;
    await sql`DELETE FROM magaza_depo_bolumleri WHERE branch_id = ${sube}`;
    await sql`DELETE FROM magaza_depolari WHERE branch_id = ${sube}`;
    await sql`DELETE FROM magaza_stok_ozetleri WHERE branch_id = ${sube}`;
    await sql`DELETE FROM perakende_urunler WHERE branch_id = ${sube}`;
  }
  await sql`DELETE FROM users WHERE email IN ${sql(EPOSTALAR)}`;
  const kisi = async (name: string, email: string, role: Kisi["role"], branchId: string): Promise<Kisi> => {
    const [r] = await sql<{ id: number; session_version: number }[]>`INSERT INTO users (name, email, role, branch_id, password_hash) VALUES (${name}, ${email}, ${role}, ${branchId}, 'x') RETURNING id, session_version`;
    return { id: r.id, name, role, branchId, sv: r.session_version };
  };
  const ozellik = sql.array(["barkod", "varyant", "stok", "malkabul", "sayim"]);
  for (const [id, ad, ulke, para, dil, sira] of [
    [SUBE, "Karen sections E2E", "KE", "KES", "en", 59],
    [SUBE_TR, "Mağaza bölümleri E2E", "TR", "TRY", "tr", 60],
  ] as const) {
    await sql`DELETE FROM branches WHERE id = ${id}`;
    await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order, country, currency, business_type, sector, locale, features)
              VALUES (${id}, ${ad}, 'fiziksel', 'asilpos', true, ${sira}, ${ulke}, ${para}, 'perakende', 'ev_yasam', ${dil}, ${ozellik})`;
    await sql`INSERT INTO integration_state (key, value) VALUES (${`pos_kasa_stok:${id}`}, ${sql.json({ seviye: 4, at: new Date().toISOString() })}) ON CONFLICT (key) DO UPDATE SET value = excluded.value`;
  }
  const urunAc = async (sube: string, ad: string, i: number) => (await sql<{ id: number }[]>`INSERT INTO perakende_urunler (branch_id, ad, barkod, kategori_yolu, satis_birimi, fiyat) VALUES (${sube}, ${ad}, ${kodOf(i)}, 'Bedroom', 'adet', ${100_000 + i}) RETURNING id`)[0].id;
  const urun: number[] = [];
  for (const [i, ad] of URUNLER.entries()) urun.push(await urunAc(SUBE, ad, i));
  return {
    mudur: await kisi("Wanjiru", EPOSTALAR[0], "manager", SUBE),
    p1: await kisi("Otieno", EPOSTALAR[1], "staff", SUBE),
    tr: await kisi("Deniz", EPOSTALAR[2], "manager", SUBE_TR),
    urun,
    urunTr: await urunAc(SUBE_TR, "Nevresim takımı çift kişilik bej", 0),
  };
}

const telefon = (width: number, o: Record<string, unknown> = {}) => ({ viewport: { width, height: 720 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: "en-GB", ...o });
const BILGISAYAR = { viewport: { width: 1280, height: 900 }, locale: "en-GB" };

const metinOf = (s: Sayfa, q: string) => s.evaluate((x) => document.querySelector(x)?.textContent ?? "", q);
const varMi = (s: Sayfa, q: string) => s.evaluate((x) => !!document.querySelector(x), q);
const ozellikOf = (s: Sayfa, q: string, ad: string) => s.evaluate(([x, a]) => document.querySelector(x)?.getAttribute(a) ?? null, [q, ad] as const);
const bekleyen = (s: Sayfa) => s.evaluate(() => Number(document.querySelector("[data-kuyruk]")?.getAttribute("data-bekleyen") ?? -1));
/** Son okutma kuyruğa yazılmadan da sıfır görünür: arka arkaya iki kez boş olmalı */
const bosKuyruk = (s: Sayfa) =>
  bekle(
    async () => {
      if ((await bekleyen(s)) !== 0) return false;
      await new Promise((r) => setTimeout(r, 400));
      return (await bekleyen(s)) === 0;
    },
    30_000,
    "kuyruk boşalmadı",
  );
/** Okuyucu gibi: karakterler ve Enter; satır çizilene kadar */
async function okut(s: Sayfa, kod: string, kez = 1): Promise<void> {
  await s.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  for (let i = 0; i < kez; i++) {
    const once = await s.evaluate(() => window.__sayimCizim?.length ?? 0);
    // Tuşlar sayfanın içinden, tek seferde: yavaş makinede kod ortasından bölünüp iki okutma olmasın
    await s.evaluate((tuslar) => {
      for (const key of tuslar) document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    }, [...kod, "Enter"]);
    await s.waitForFunction((n) => (window.__sayimCizim?.length ?? 0) > n, once, { timeout: 15_000 });
  }
}
async function duzen(s: Sayfa, ad: string, alan: string, turkce = false): Promise<void> {
  // Pencereler alttan kayarak gelir: hareket bitsin
  await new Promise((r) => setTimeout(r, 350));
  const d = await s.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  denetle(d.sw <= d.cw, `${ad}: yatay taşma yok (${d.sw} / ${d.cw} px)`);
  const kucuk: string[] = [];
  for (const o of await s.$$(`${alan} button, ${alan} select, ${alan} summary, ${alan} a, ${alan} input:not([type=checkbox]):not([type=radio]), ${alan} label:has(input)`)) {
    if (!(await o.isVisible())) continue;
    const k = await o.boundingBox();
    if (k && k.width > 0 && (k.height < 43.5 || k.width < 43.5)) kucuk.push(`${await o.evaluate((e) => e.getAttribute("aria-label") ?? e.textContent?.trim().slice(0, 24) ?? e.tagName)} ${Math.round(k.width)}x${Math.round(k.height)}`);
  }
  if (d.cw < 768) denetle(!kucuk.length, `${ad}: hedefler en az 44 px${kucuk.length ? ` (${kucuk.join(", ")})` : ""}`);
  const metin = await metinOf(s, alan);
  if (!turkce) denetle(metin.length > 0 && !/[çğışöüÇĞİŞÖÜ]/.test(metin), `${ad}: Türkçe harf yok`);
}

/** Alandaki her düğme ve bağlantı ekranın içinde ve üstü açık: kaydırınca orta noktasına basılır */
async function ulasilir(s: Sayfa, ad: string, alan: string): Promise<void> {
  const disarida = await s.evaluate((q) => {
    const genislik = document.documentElement.clientWidth;
    return [...document.querySelectorAll<HTMLElement>(q)].flatMap((e) => {
      e.scrollIntoView({ block: "center" });
      const k = e.getBoundingClientRect();
      if (!k.width) return [];
      const ust = document.elementFromPoint(k.left + k.width / 2, k.top + k.height / 2);
      return k.left >= 0 && k.right <= genislik && ust && (e.contains(ust) || ust.contains(e)) ? [] : [`${e.getAttribute("aria-label") ?? e.textContent?.trim().slice(0, 24)} ${Math.round(k.left)}…${Math.round(k.right)}`];
    });
  }, `${alan} button, ${alan} a`);
  denetle(!disarida.length, `${ad}: her düğmeye ulaşılır${disarida.length ? ` (${disarida.join(", ")})` : ""}`);
}

function sunucuyuAc(env: Record<string, string>): ChildProcess {
  const kip = GELISTIRME ? "development" : "production";
  const p = spawn(process.execPath, [join(root, "node_modules/next/dist/bin/next"), GELISTIRME ? "dev" : "start", "-p", String(PORT)], { cwd: root, env: { ...process.env, ...env, NODE_ENV: kip, PORT: String(PORT) }, stdio: ["ignore", "pipe", "pipe"] });
  p.stdout?.resume();
  p.stderr?.on("data", (d: Buffer) => {
    if (/error/i.test(d.toString())) process.stderr.write(`  [sunucu] ${d.toString().slice(0, 600)}`);
  });
  return p;
}
async function sunucuyuKapat(p: ChildProcess): Promise<void> {
  if (p.exitCode !== null) return;
  await new Promise<void>((r) => {
    p.once("exit", () => r());
    p.kill("SIGTERM");
    setTimeout(() => p.kill("SIGKILL"), 5_000).unref();
  });
}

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
    console.error("Playwright bulunamadı: NODE_PATH'e kurulu olduğu node_modules'ü verin.");
    process.exit(2);
  }
  if (EKRAN) mkdirSync(EKRAN, { recursive: true });

  // Oturum imzası: sunucuyla aynı (rastgele, yazdırılmaz) anahtar
  const AUTH_SECRET = randomBytes(36).toString("base64url");
  Object.assign(process.env, { AUTH_SECRET, NODE_ENV: GELISTIRME ? "development" : "production", ...yalnizBuAdres(DB_URL) });
  const req = createRequire(join(root, "scripts/x.js"));
  const sOnly = req.resolve("server-only");
  req.cache[sOnly] = { id: sOnly, filename: sOnly, loaded: true, exports: {} } as unknown as NodeJS.Module;
  const session = (await import("../src/server/auth/session")) as typeof import("../src/server/auth/session");
  const b = await import("../src/server/perakende/stok-belgesi");
  const db = (await import("../src/server/db")).getDb();
  const kasaModulleri = { belge: b, kasa: await import("../src/server/perakende/stok-kasa"), cikti: await import("../src/server/perakende/stok-kasa-cikti") };
  const { ZamanliKasa: Kasa } = await import("../tests/helpers/zamanli-kasa");
  const sql = postgres(DB_URL, { max: 2, onnotice: () => {} });
  let sunucu: ChildProcess | null = null;
  const tarayici = await pw.chromium.launch().catch(() => pw!.chromium.launch({ channel: "chrome" }));

  const oturumlu = async (k: Kisi, o: Record<string, unknown>): Promise<{ s: Sayfa; baglam: Baglam }> => {
    const baglam = await tarayici.newContext(o);
    const guvenli = session.SESSION_COOKIE.startsWith("__Host-");
    await baglam.addCookies([{ name: session.SESSION_COOKIE, value: await session.signSession({ sub: String(k.id), name: k.name, role: k.role, sv: k.sv }), url: guvenli ? BASE.replace(/^http:/, "https:") : BASE, httpOnly: true, secure: guvenli, sameSite: "Lax" }]);
    const s = await baglam.newPage();
    if (GELISTIRME) s.setDefaultTimeout(SURE);
    s.on("pageerror", (e) => hatalar.push(`sayfa hatası (${k.name}): ${e.message}`));
    await s.addInitScript(`var __name = (f) => f; window.__yerelKalsin = false; (${sahteKamera.toString()})();`);
    // Sunucunun çizdiğiyle tarayıcınınki ayrışırsa React yalnız geliştirme sunucusunda söyler. Ekran görüntüsü alınırken imleç
    // gizlenir (caret-color): sayfa o sırada canlanıyorsa çıkan fark sayfanın değildir
    s.on("console", (k) => {
      if (/hydrat/i.test(k.text()) && !/caret-color/.test(k.text())) hatalar.push(`sunucu ve tarayıcı ayrıştı, ${s.url()}: ${k.text().slice(0, 4000)}`);
    });
    return { s, baglam };
  };
  const ekran = async (s: Sayfa, ad: string, tam = true) => {
    if (!EKRAN) return;
    // Geliştirme sunucusunun göstergesi görüntüye girmesin
    await s.evaluate(() => document.querySelectorAll<HTMLElement>("nextjs-portal").forEach((x) => (x.style.display = "none")));
    await s.screenshot({ path: join(EKRAN, `${ad}.png`), fullPage: tam });
  };
  const git = (s: Sayfa, yol: string) => s.goto(`${BASE}${yol}`, { waitUntil: GELISTIRME ? "load" : "networkidle", timeout: SURE });
  const hazir = (s: Sayfa) => s.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: SURE });
  const belgeNo = (s: Sayfa) => Number(/\/(\d+)(\?|$)/.exec(s.url())![1]);
  const durumOf = async (id: number) => (await sql<{ durum: string }[]>`SELECT durum FROM magaza_stok_belgeleri WHERE id = ${id}`)[0].durum;
  /** Belgenin okutmaları, bölüm adıyla */
  const okutulan = async (id: number) =>
    Object.fromEntries((await sql<{ ad: string | null; n: number }[]>`SELECT d.ad, sum(o.adet)::int AS n FROM magaza_stok_okutmalari o LEFT JOIN magaza_depo_bolumleri d ON d.id = o.bolum_id WHERE o.belge_id = ${id} GROUP BY 1 ORDER BY 1`).map((x) => [x.ad ?? "yok", x.n]));
  const bolumNo = async (sube: string, ad: string) => (await sql<{ id: number }[]>`SELECT id FROM magaza_depo_bolumleri WHERE branch_id = ${sube} AND depo_id IS NULL AND ad = ${ad}`)[0]?.id;
  /** Ürünün bölümlerdeki kaydı, adla */
  const kayit = async (urun: number) =>
    Object.fromEntries((await sql<{ ad: string; n: number }[]>`SELECT d.ad, sum(h.miktar)::int AS n FROM magaza_stok_bolum_hareketleri h JOIN magaza_depo_bolumleri d ON d.id = h.bolum_id WHERE h.urun_id = ${urun} GROUP BY 1 HAVING sum(h.miktar) <> 0 ORDER BY 1`).map((x) => [x.ad, x.n]));
  const bolumSayisi = async (sube: string) => (await sql`SELECT 1 FROM magaza_depo_bolumleri WHERE branch_id = ${sube}`).length;
  const simdikiBolum = (s: Sayfa) => metinOf(s, "[data-bolum-secici]");
  /** Sayan ekranda yazılacak bölüm adı kutusu yok: listenin arama kutusundan başka metin alanı aranır */
  const yaziKutusu = (s: Sayfa, alan: string) => s.evaluate((q) => [...document.querySelectorAll(`${q} input:not([type=checkbox]):not([type=radio]):not([type=search]):not([type=hidden]), ${q} textarea`)].map((e) => e.outerHTML.slice(0, 120)), alan);
  /** Şimdiki bölümün listesinden sıradaki yeni bölüm */
  const bolumEkle = async (s: Sayfa, ad: string) => {
    await s.click("[data-bolum-secici]");
    await s.click(`dialog[open] [data-yeni-bolum='${ad}']`);
    await bekle(async () => (await simdikiBolum(s)).includes(ad) && !(await varMi(s, "dialog[open]")), 15_000, `${ad} seçilmedi`);
  };
  const formdanAc = async (s: Sayfa): Promise<number> => {
    await s.click("main form button[type='submit']");
    await s.waitForURL(/\/sayim\/\d+$/, { timeout: SURE });
    await hazir(s);
    return belgeNo(s);
  };
  const bitirVeOnayla = async (kim: Sayfa, mudur: Sayfa, kasa: InstanceType<typeof Kasa>, id: number, yanitlar: string[]) => {
    await kim.click("[data-sayim-bitir]");
    await bekle(async () => !(await kim.isDisabled("[data-bitir-onay]")), 20_000, "Bitir açılmadı");
    await kim.click("[data-bitir-onay]");
    await bekle(async () => (await durumOf(id)) === "kasada", 20_000, "sayım bitmedi");
    await kasa.sonuc(id);
    await git(mudur, `${SAYIM}/${id}`);
    await mudur.waitForSelector("[data-bolum-onay-paneli]", { timeout: SURE });
    for (const y of yanitlar) await mudur.click(y);
  };
  const uygula = async (mudur: Sayfa, kasa: InstanceType<typeof Kasa>, id: number) => {
    if (await mudur.isDisabled("[data-onayla]")) {
      await ekran(mudur, "onay-engeli", false);
      throw new Error(`Onay kapalı: ${await ozellikOf(mudur, "[data-onay-engeli]", "data-onay-engeli")} · ${(await metinOf(mudur, "[data-bolum-onay-paneli]")).slice(0, 700)}`);
    }
    await mudur.click("[data-onayla]");
    await mudur.click("[data-onay-onay]");
    await bekle(async () => (await durumOf(id)) === "onaylandi", 20_000, "onaylanmadı");
    denetle((await kasa.uygula(id)) === "uygulandi", "kasa rakamları kabul etti");
  };

  try {
    const v = await hazirla(sql);
    const [havlu, kavanoz] = v.urun;
    const kasa = new Kasa(db, SUBE, "KASA-e2e-magbol", kasaModulleri);
    const kasaTr = new Kasa(db, SUBE_TR, "KASA-e2e-magbol-tr", kasaModulleri);
    // Kasada eski bir bakiye: havlu 4 (yanlış), kavanoz 6
    kasa.oyna(null, havlu, Date.now() - 7_200_000, 4);
    kasa.oyna(null, kavanoz, Date.now() - 7_200_000, 6);
    kasaTr.oyna(null, v.urunTr, Date.now() - 7_200_000, 9);
    await kasa.ozet();
    await kasaTr.ozet();
    // Açılış sayımı yapılmış, raf notu yazılmış mağaza: iki ay önceki bölümsüz sayım
    for (const [sube, kisi, urun] of [[SUBE, v.mudur, havlu], [SUBE_TR, v.tr, v.urunTr]] as const) {
      const once = new Date(Date.now() - 60 * 86_400_000);
      const [{ id }] = await sql<{ id: number }[]>`INSERT INTO magaza_stok_belgeleri (branch_id, tur, durum, kapsam, acilis, surum, acan_id, acildi_at, bitti_at, onaylandi_at, uygulandi_at)
        VALUES (${sube}, 'sayim', 'uygulandi', 'tam', true, 1, ${kisi.id}, ${once}, ${once}, ${once}, ${once}) RETURNING id`;
      await sql`INSERT INTO magaza_stok_okutmalari (id, belge_id, urun_id, adet, zaman, istemci_zamani, cihaz, kisi_id, kisi_adi, bolum) VALUES (${randomUUID()}, ${id}, ${urun}, 1, ${once}, ${once}, 'telefon-eski-1', ${kisi.id}, ${kisi.name}, ${sube === SUBE ? "Shelf by the door" : "Kapı yanı raf"})`;
    }
    sunucu = sunucuyuAc({ ...yalnizBuAdres(DB_URL), AUTH_SECRET, ADMIN_2FA_OPTIONAL: "1", TZ: "UTC" });
    await bekle(async () => (await fetch(`${BASE}/giris`, { redirect: "manual" })).status < 500, 240_000, "sunucu açılmadı");
    console.log(`Sunucu ${BASE}${GELISTIRME ? " (next dev)" : ""}, Chromium ${tarayici.version()}`);
    if (GELISTIRME) {
      // Sayfalar baştan derlenir: denemenin süreleri derlemeyi beklemesin
      const isin = await oturumlu(v.mudur, BILGISAYAR);
      for (const yol of [`${SAYIM}/yeni`, `${SAYIM}/1`, SAYIM, BOLUMLER, OZET]) await git(isin.s, yol);
      await isin.baglam.close();
    }

    console.log("1. Bölümü olmayan mağazada aç (personel, 390 px)");
    const p = await oturumlu(v.p1, telefon(390));
    await git(p.s, `${SAYIM}/yeni`);
    await p.s.waitForSelector("[data-yeni-numara='1']");
    denetle(await p.s.isChecked("[data-kapsam-secenegi='bolum'] input"), "bölümü olmayan mağazada da bölüm sayımı seçili gelir");
    denetle(/no sections here yet/i.test(await metinOf(p.s, "[data-bolum-secimi]")), "bölüm seçileceği yazılı");
    denetle(/Different sections are added up/.test(await metinOf(p.s, "[data-bolum-kurali]")), "kural tek cümle");
    denetle((await p.s.$$("[data-yeni-numara]")).length === 3 && (await p.s.$$("[data-yeni-numara]:checked")).length === 0 && /Section 1[\s\S]*Section 2[\s\S]*Section 3/.test(await metinOf(p.s, "[data-sayilacak-bolumler]")), "üç hazır bölüm, hiçbiri seçili değil");
    denetle((await yaziKutusu(p.s, "main form")).length === 0, "sayım açarken ad yazılacak kutu yok");
    await duzen(p.s, "Bölümü olmayan mağaza 390 px", "main form");
    await ekran(p.s, "1-ilk-bolum-390-acik-en");
    await p.s.click("main form button[type='submit']");
    await p.s.waitForSelector("main form [role='alert']");
    denetle(/\/yeni$/.test(p.s.url()) && (await sql`SELECT 1 FROM magaza_depo_bolumleri WHERE branch_id = ${SUBE}`).length === 0, "bölüm seçilmeden sayım açılmaz, bölüm de açılmaz");
    await p.s.click("[data-yeni-numara='1']");
    const id = await formdanAc(p.s);
    const birinci = await bolumNo(SUBE, "Section 1");
    denetle(!!birinci && (await sql`SELECT 1 FROM magaza_depo_bolumleri WHERE branch_id = ${SUBE}`).length === 1, "yalnız seçilen bölüm kaydedildi");

    console.log("2. Sayarken yeni bölüm (personel, 390 px)");
    denetle(/Section 1/.test(await simdikiBolum(p.s)), "tek bölüm kendiliğinden seçili");
    await okut(p.s, kodOf(0), 5);
    await p.s.click("[data-bolum-secici]");
    await p.s.waitForSelector("dialog[open] [data-yeni-bolum='Section 2']");
    denetle((await p.s.$$("dialog[open] [data-yeni-bolum]")).length === 1 && (await yaziKutusu(p.s, "dialog[open]")).length === 0, "sayarken sıradaki numarayla tek düğme, yazılacak kutu yok");
    await bosKuyruk(p.s);
    const okutma = (await sql`SELECT 1 FROM magaza_stok_okutmalari WHERE belge_id = ${id}`).length;
    await p.s.keyboard.type(kodOf(1), { delay: 4 });
    await p.s.keyboard.press("Enter");
    await new Promise((r) => setTimeout(r, 1_000));
    denetle((await bekleyen(p.s)) === 0 && (await sql`SELECT 1 FROM magaza_stok_okutmalari WHERE belge_id = ${id}`).length === okutma && (await bolumSayisi(SUBE)) === 1, "liste açıkken okutulan barkod ne bölüm olur ne okutma");
    denetle(/Not recorded: choose the section first/.test(await metinOf(p.s, "[data-liste-uyarisi]")), "neden listenin üstünde yazar");
    if (!(await varMi(p.s, "dialog[open]"))) await p.s.click("[data-bolum-secici]");
    await duzen(p.s, "Sayarken bölüm listesi 390 px", "dialog[open]");
    await ekran(p.s, "2-liste-390-acik-en", false);
    await p.baglam.setOffline(true);
    await p.s.click("dialog[open] [data-yeni-bolum='Section 2']");
    await bekle(async () => /Section 2/.test(await simdikiBolum(p.s)) && !(await varMi(p.s, "dialog[open]")), 15_000, "bağlantısız eklenen bölüm seçilmedi");
    await okut(p.s, kodOf(0), 4);
    await okut(p.s, kodOf(1), 2);
    denetle(!(await bolumNo(SUBE, "Section 2")) && (await bekleyen(p.s)) > 0, "bağlantı yokken okutmalar telefonda bekler");
    denetle(/will be saved when the connection is back/.test(await metinOf(p.s, "[data-sayim-ekrani]")), "bölümün bağlantı gelince kaydedileceği yazar");
    await ekran(p.s, "2-baglantisiz-390-acik-en");
    await p.baglam.setOffline(false);
    await p.s.evaluate(() => window.dispatchEvent(new Event("online")));
    await bosKuyruk(p.s);
    denetle(JSON.stringify(await okutulan(id)) === JSON.stringify({ "Section 1": 5, "Section 2": 6 }), `okutmalar kendi bölümünde (${JSON.stringify(await okutulan(id))})`);
    const ikinciBolum = await bolumNo(SUBE, "Section 2");
    await bekle(async () => (await ozellikOf(p.s, "[data-bolum-secici]", "data-bolum-secici")) === String(ikinciBolum), 15_000, "seçim sunucunun numarasına geçmedi");
    // Formdan gelinen sayfada kamera için sayfa bir kez yenilenir, pencere kendiliğinden açılıp dokunuş bekler
    await p.s.click("[data-kamera-dugmesi]");
    await p.s.waitForSelector("[data-kamera-penceresi][data-durum='dokunus'], [data-kamera-penceresi][data-durum='canli']", { timeout: SURE });
    if (await varMi(p.s, "[data-kamera-baslat]")) await p.s.click("[data-kamera-baslat]");
    await p.s.waitForSelector("[data-kamera-penceresi][data-durum='canli']", { timeout: SURE });
    denetle(/Section 2/.test(await metinOf(p.s, "[data-kamera-secim]")), "sayfa yenilenince seçilen bölüm seçili kalır");
    await p.s.click("[data-kamera-secim]");
    await p.s.waitForSelector("[data-kamera-secim-listesi] [data-yeni-bolum='Section 3']");
    denetle((await yaziKutusu(p.s, "[data-kamera-secim-listesi]")).length === 0, "kamera penceresinde yazılacak kutu yok");
    await duzen(p.s, "Kamerada bölüm listesi 390 px", "[data-kamera-secim-listesi]");
    await ekran(p.s, "2-kamera-liste-390-en", false);
    await p.s.click("[data-kamera-secim-listesi] [data-yeni-bolum='Section 3']");
    await bekle(async () => /Section 3/.test(await metinOf(p.s, "[data-kamera-secim]")) && !(await varMi(p.s, "[data-kamera-secim-listesi]")), 15_000, "kamerada yeni bölüm seçilmedi");
    await p.s.waitForSelector("[data-kamera-penceresi][data-durum='canli']", { timeout: 15_000 });
    await p.s.evaluate((k) => void (window.__kamera!.kod = k), kodOf(1));
    await p.s.waitForFunction((k) => document.querySelector("[data-kamera-kod]")?.getAttribute("data-kamera-kod") === k, kodOf(1), { timeout: 20_000 });
    await p.s.evaluate(() => void (window.__kamera!.kod = null));
    await ekran(p.s, "2-kamera-390-en", false);
    await p.s.click("[data-kamera-kapat]");
    await bosKuyruk(p.s);
    denetle((await okutulan(id))["Section 3"] === 1, "kamerayla okutulan yeni bölüme yazıldı");

    console.log("3. Sayım sürerken ad değiştirme yalnız bölümler sayfasında (yetkili, 1280 px)");
    const m = await oturumlu(v.mudur, BILGISAYAR);
    await git(m.s, `${SAYIM}/${id}`);
    await hazir(m.s);
    const cam = await bolumNo(SUBE, "Section 3");
    if (await varMi(m.s, "[data-bolum-secici]")) await m.s.click("[data-bolum-secici]");
    denetle((await yaziKutusu(m.s, "dialog[open], [data-bolum-sorusu]")).length === 0 && !(await varMi(m.s, "[data-bolum-duzenle]")), "yetkilinin sayım ekranında da ad yazılmaz");
    await ekran(m.s, "3-liste-1280-acik-en", false);
    await git(m.s, BOLUMLER);
    await m.s.click(`[data-depo-bolumu='${cam}'] [data-bolum-duzenle]`);
    await m.s.fill("[data-bolum-adi]", "Front window");
    await m.s.click(`[data-depo-bolumu='${cam}'] button[type='submit']`);
    await bekle(async () => (await bolumNo(SUBE, "Front window")) === cam, 15_000, "ad değişmedi");
    denetle((await okutulan(id))["Front window"] === 1, "ad değişince okutma aynı bölümde kalır");
    await git(p.s, `${SAYIM}/${id}`);
    await hazir(p.s);
    await bekle(async () => /Front window/.test(await metinOf(p.s, "[data-sayilan-bolumler]")), 15_000, "telefonda yeni ad görünmedi");
    await p.s.click(await varMi(p.s, "[data-bolum-secici]") ? "[data-bolum-secici]" : "[data-bolum-ekle]");
    await p.s.waitForSelector("dialog[open]");
    denetle(!(await varMi(p.s, "dialog[open] [data-yeni-bolum='Section 3']")) && (await varMi(p.s, "dialog[open] [data-yeni-bolum='Section 4']")), "adı değişen bölümün numarası yeniden verilmez");
    await git(p.s, `${SAYIM}/${id}`);
    await hazir(p.s);
    await duzen(p.s, "Sayım ekranı 390 px", "[data-sayim-ekrani]");
    await ekran(p.s, "3-sayim-390-acik-en");

    console.log("4. Onay ve Stok özeti (yetkili, 1280 px)");
    await bitirVeOnayla(p.s, m.s, kasa, id, []);
    denetle(!/No section/.test(await metinOf(m.s, "[data-bolum-onay-paneli]")), "mağazanın onayında \"No section\" yazmaz");
    denetle(/Section 1: 5 pieces/.test(await metinOf(m.s, "[data-onay-bolumleri]")) && /Section 2: 6 pieces/.test(await metinOf(m.s, "[data-onay-bolumleri]")) && /Total: 12 pieces/.test(await metinOf(m.s, "[data-onay-toplami]")), "onay bölüm bölüm adedi ve toplamı yazar");
    await duzen(m.s, "Onay 1280 px", "[data-bolum-onay-paneli]");
    await ekran(m.s, "4-onay-1280-acik-en");
    if (await m.s.isDisabled("[data-onayla]")) {
      console.log(`    onay engeli: ${await ozellikOf(m.s, "[data-onay-engeli]", "data-onay-engeli")}`);
      for (const y of ["[data-yanit='eksik']", "[data-yanit='sifirla']"]) if (await varMi(m.s, y)) await m.s.click(y);
    }
    await uygula(m.s, kasa, id);
    denetle(kasa.stok(null, havlu) === 9 && JSON.stringify(await kayit(havlu)) === JSON.stringify({ "Section 1": 5, "Section 2": 4 }), `havlu 5 + 4 = 9 (${kasa.stok(null, havlu)}, ${JSON.stringify(await kayit(havlu))})`);
    denetle(kasa.stok(null, kavanoz) === 3, `kavanoz 2 + 1 = 3 (${kasa.stok(null, kavanoz)})`);
    kasa.oyna(null, havlu, Date.now(), -2);
    await kasa.ozet();
    await git(m.s, OZET);
    const satir = await m.s.evaluate((ad) => [...document.querySelectorAll("[data-stok-satiri]")].find((x) => x.textContent?.includes(ad))?.textContent ?? "", URUNLER[0]);
    denetle(/Section 1: 5/.test(satir) && /Section 2: 4/.test(satir) && /2/.test(satir) && /not known from which section/.test(satir) && !/No section/.test(satir), `çıkan mal bölümü bilinmeyen diye yazar (${satir})`);
    denetle(/Section 1: 5 pieces · Section 2: 6 pieces/.test(await metinOf(m.s, "[data-son-sayim] [data-bolum-adetleri]")), "Stok özeti son sayımın bölümlerini adediyle yazar");
    await duzen(m.s, "Stok özeti 1280 px", "[data-stok-ozeti]");
    await ekran(m.s, "4-stok-ozeti-1280-acik-en");

    console.log("5. Yalnız bir bölüm yeniden sayılır");
    await git(p.s, `${SAYIM}/yeni`);
    await p.s.waitForSelector("[data-sayilacak-bolumler]");
    denetle(await p.s.isChecked("[data-kapsam-secenegi='bolum'] input"), "bölümü olan mağazada bölüm sayımı önde gelir");
    denetle(/Last count/.test(await metinOf(p.s, "[data-sayilacak-bolumler]")) && !/\d+ pieces/.test(await metinOf(p.s, "[data-sayilacak-bolumler]")), "bölümün son sayım günü yazar, adedi yazmaz");
    await duzen(p.s, "Kayıtlı bölümlerle aç 390 px", "main form");
    await ekran(p.s, "5-ac-390-acik-en");
    await p.s.click(`[data-sayilacak-bolum='${birinci}']`);
    denetle((await p.s.$$("[data-yeni-numara]")).length === 0 && /Add new section: Section 4/.test(await metinOf(p.s, "[data-yeni-bolum-ekle]")), "kayıtlı bölümler ve sıradaki numarayla tek düğme");
    const ikinci = await formdanAc(p.s);
    for (const [kim, ad] of [[p.s, "390"], [m.s, "1280"]] as const) {
      await git(kim, SAYIM);
      denetle(new RegExp(`Count #${ikinci} is still going`).test(await metinOf(kim, "[data-acik-sayim]")) && /choose the section when you start/.test(await metinOf(kim, "[data-acik-sayim]")), `listede yeni sayımın neden açılamadığı yazar (${ad} px)`);
      await duzen(kim, `Sayım listesi ${ad} px`, "main");
      await ekran(kim, `5-liste-${ad}-acik-en`);
    }
    denetle(!(await varMi(p.s, "[data-bolum-adetleri]")) && /Section 1: 5 pieces/.test(await metinOf(m.s, `[data-sayim-satiri='${id}'] [data-bolum-adetleri]`)), "adetler yalnız yetkilinin listesinde");
    await git(p.s, `${SAYIM}/${ikinci}`);
    await hazir(p.s);
    // 1. bölümden iki havlu satılmıştı: orada 3 bulunur
    await okut(p.s, kodOf(0), 3);
    await bosKuyruk(p.s);
    await bitirVeOnayla(p.s, m.s, kasa, ikinci, []);
    await duzen(m.s, "İkinci onay 1280 px", "[data-bolum-onay-paneli]");
    await ekran(m.s, "5-onay-1280-acik-en");
    if (await m.s.isDisabled("[data-onayla]")) console.log(`    onay engeli: ${await ozellikOf(m.s, "[data-onay-engeli]", "data-onay-engeli")}`);
    await uygula(m.s, kasa, ikinci);
    denetle(kasa.stok(null, havlu) === 7 && JSON.stringify(await kayit(havlu)) === JSON.stringify({ "Section 1": 3, "Section 2": 4 }), `satılan yeniden düşülmez, toplam 3 + 4 = 7 (${kasa.stok(null, havlu)}, ${JSON.stringify(await kayit(havlu))})`);
    denetle(kasa.stok(null, kavanoz) === 3, "sayılmayan bölümler olduğu gibi kalır");
    await kasa.ozet();

    console.log("6. Mağazanın bölümleri (yetkili, 1280 px)");
    await git(m.s, BOLUMLER);
    await m.s.waitForSelector("[data-depo-bolumu]");
    await m.s.fill("[data-yeni-bolum]", "Back corridor by the fitting rooms");
    await m.s.click("[data-bolum-ekle]");
    await bekle(async () => !!(await bolumNo(SUBE, "Back corridor by the fitting rooms")) && /Back corridor/.test(await metinOf(m.s, "main")), 15_000, "sayfada bölüm eklenmedi");
    await m.s.click(`[data-depo-bolumu='${ikinciBolum}'] [data-bolum-duzenle]`);
    await m.s.fill("[data-bolum-adi]", "Till");
    await m.s.click(`[data-depo-bolumu='${ikinciBolum}'] button[type='submit']`);
    await bekle(async () => (await bolumNo(SUBE, "Till")) === ikinciBolum, 15_000, "sayfada ad değişmedi");
    await bekle(async () => /Till/.test(await metinOf(m.s, `[data-depo-bolumu='${ikinciBolum}']`)), 15_000, "yeni ad sayfada görünmedi");
    await duzen(m.s, "Mağazanın bölümleri 1280 px", "main");
    await ekran(m.s, "6-bolumler-1280-acik-en");
    denetle((await ozellikOf(m.s, `[data-bolumu-say='${birinci}']`, "href"))?.startsWith(`${SAYIM}/yeni?`) === true, "Bu bölümü say, sayım açmaya gider");
    await m.s.click(`[data-bolumu-say='${birinci}']`);
    await m.s.waitForSelector(`[data-sayilacak-bolum='${birinci}']:checked`, { timeout: SURE });
    denetle((await m.s.$$("[data-sayilacak-bolum]:checked")).length === 1, "yalnız o bölüm işaretli gelir");
    const dar = await oturumlu(v.mudur, telefon(320));
    await git(dar.s, BOLUMLER);
    await duzen(dar.s, "Mağazanın bölümleri 320 px", "main");
    await ulasilir(dar.s, "Mağazanın bölümleri 320 px", "main");
    await ekran(dar.s, "6-bolumler-320-acik-en");
    // El terminali ad kutusuna yazar: kod çıkar, yazılan kalır, neden yazar
    await dar.s.fill("[data-yeni-bolum]", "Shelf");
    await dar.s.keyboard.type(kodOf(1), { delay: 4 });
    await dar.s.keyboard.press("Enter");
    await bekle(async () => /was not added to the name/.test(await metinOf(dar.s, "main")), 15_000, "bölümler sayfasında okutma söylenmedi");
    denetle((await dar.s.inputValue("[data-yeni-bolum]")) === "Shelf" && (await sql`SELECT 1 FROM magaza_depo_bolumleri WHERE branch_id = ${SUBE} AND ad LIKE '%628%'`).length === 0, "bölümler sayfasında okutulan kod ada girmez, yazılan kalır");
    await ekran(dar.s, "6-okutma-ada-girmez-320-acik-en");
    for (const w of [360, 390]) {
      const orta = await oturumlu(v.mudur, telefon(w));
      await git(orta.s, BOLUMLER);
      await ulasilir(orta.s, `Mağazanın bölümleri ${w} px`, "main");
      await ekran(orta.s, `6-bolumler-${w}-acik-en`);
      await orta.baglam.close();
    }
    await git(dar.s, `${SAYIM}/${ikinci}`);
    await duzen(dar.s, "Uygulanan sayım 320 px", "main");
    await ekran(dar.s, "6-uygulanan-320-acik-en");
    await dar.baglam.close();

    console.log("7. Yakında tam sayılmış mağaza");
    const tam = (await b.belgeAc(v.mudur, SUBE, { tur: "sayim", kapsam: "tam" }, db)).id;
    const an = new Date().toISOString();
    await b.okutmalariYaz(v.mudur, tam, { cihaz: "telefon-wanjiru-1", cihazAdi: "Zebra 2", gonderim: an, olaylar: [{ id: randomUUID(), zaman: an, adet: 7, urunId: havlu, bolumId: birinci }, { id: randomUUID(), zaman: an, adet: 3, urunId: kavanoz, bolumId: birinci }] }, db);
    await b.sayimiBitir(v.mudur, tam, db);
    await kasa.sonuc(tam);
    await sql`UPDATE magaza_stok_belgeleri SET durum = 'onaylandi', onaylandi_at = now() WHERE id = ${tam}`;
    await kasa.uygula(tam);
    await git(m.s, `${SAYIM}/yeni`);
    denetle(!(await varMi(m.s, "[data-son-tam-sayim]")), "bölüm sayımında uyarı yok");
    await m.s.click("[data-kapsam-secenegi='tam'] input");
    await m.s.waitForSelector(`[data-son-tam-sayim='${tam}']`);
    denetle(/a new full count replaces it, the two are not added up/.test(await metinOf(m.s, "[data-son-tam-sayim]")), "yeni tam sayım öncekinin yerine geçer");
    await duzen(m.s, "Tam sayım uyarısı 1280 px", "main form");
    await ekran(m.s, "7-tam-uyarisi-1280-acik-en");
    await m.s.click("[data-bolum-sayimina]");
    denetle(await m.s.isChecked("[data-kapsam-secenegi='bolum'] input"), "uyarının düğmesi bölüm sayımına geçirir");
    console.log("8. Türkçe mağaza, koyu görünüm (320 px ve 1280 px)");
    const t = await oturumlu(v.tr, telefon(320, { colorScheme: "dark", locale: "tr-TR" }));
    await git(t.s, `${SAYIM}/yeni`);
    await t.s.waitForSelector("[data-yeni-numara='1']");
    denetle(/1\. bölüm[\s\S]*2\. bölüm[\s\S]*3\. bölüm/.test(await metinOf(t.s, "[data-sayilacak-bolumler]")) && (await yaziKutusu(t.s, "main form")).length === 0, "1., 2. ve 3. bölüm hazır, yazılacak kutu yok");
    await duzen(t.s, "Bölümü olmayan mağaza (Türkçe) 320 px", "main form", true);
    await ulasilir(t.s, "Bölümü olmayan mağaza (Türkçe) 320 px", "main form");
    await ekran(t.s, "8-ilk-bolum-320-koyu-tr");
    for (const n of [1, 2]) await t.s.click(`[data-yeni-numara='${n}']`);
    const tr = await formdanAc(t.s);
    // İki bölüm: önce sorulur, seçilmeden okutulan yazılmaz
    await t.s.waitForSelector("[data-bolum-sorusu]");
    await t.s.keyboard.type(kodOf(0), { delay: 4 });
    await t.s.keyboard.press("Enter");
    await bekle(async () => /Yazılmadı: önce saydığınız bölümü seçin/.test(await metinOf(t.s, "[data-sayim-ekrani]")), 15_000, "bölüm seçilmeden okutma uyarısı");
    denetle((await sql`SELECT 1 FROM magaza_stok_okutmalari WHERE belge_id = ${tr}`).length === 0 && (await bekleyen(t.s)) === 0, "bölüm seçilmeden okutulan yazılmaz");
    await ekran(t.s, "8-soru-320-koyu-tr");
    await t.s.click(`[data-bolum-sorusu] [data-bolum-secenegi='${await bolumNo(SUBE_TR, "1. bölüm")}']`);
    await t.s.waitForSelector("[data-bolum-secici]");
    await okut(t.s, kodOf(0), 6);
    await t.s.click("[data-bolum-secici]");
    await t.s.waitForSelector("dialog[open] [data-bolum-listesi]");
    await duzen(t.s, "Bölüm listesi (Türkçe) 320 px", "dialog[open]", true);
    await ulasilir(t.s, "Bölüm listesi (Türkçe) 320 px", "dialog[open]");
    await ekran(t.s, "8-bolum-listesi-320-koyu-tr", false);
    await t.s.click(`dialog[open] [data-bolum-secenegi='${await bolumNo(SUBE_TR, "2. bölüm")}']`);
    await bekle(async () => !(await varMi(t.s, "dialog[open]")), 15_000, "liste kapanmadı");
    await okut(t.s, kodOf(0), 1);
    denetle((await bolumSayisi(SUBE_TR)) === 2, "yalnız seçilen bölümler kaydedildi");
    await bosKuyruk(t.s);
    const tm = await oturumlu(v.tr, { ...BILGISAYAR, colorScheme: "dark", locale: "tr-TR" });
    await bitirVeOnayla(t.s, tm.s, kasaTr, tr, []);
    denetle(!/Bölümsüz/.test(await metinOf(tm.s, "[data-bolum-onay-paneli]")), "Türkçe onayda \"Bölümsüz\" yazmaz");
    await duzen(tm.s, "Onay (Türkçe) 1280 px", "[data-bolum-onay-paneli]", true);
    await ekran(tm.s, "8-onay-1280-koyu-tr");
    await git(t.s, `${SAYIM}/${tr}`);
    await t.s.waitForSelector("[data-bolum-onay-paneli]", { timeout: SURE });
    await duzen(t.s, "Onay (Türkçe) 320 px", "[data-bolum-onay-paneli]", true);
    await ekran(t.s, "8-onay-320-koyu-tr");
    if (await varMi(tm.s, "[data-yanit='birak']")) await tm.s.click("[data-yanit='birak']");
    await uygula(tm.s, kasaTr, tr);
    kasaTr.oyna(null, v.urunTr, Date.now(), -1);
    await kasaTr.ozet();
    await git(t.s, OZET);
    await duzen(t.s, "Stok özeti (Türkçe) 320 px", "[data-stok-ozeti]", true);
    denetle(!/Bölümsüz/.test(await metinOf(t.s, "[data-stok-ozeti]")), "Türkçe özette \"Bölümsüz\" yazmaz");
    await ekran(t.s, "8-stok-ozeti-320-koyu-tr");
    await git(tm.s, BOLUMLER);
    await duzen(tm.s, "Mağazanın bölümleri (Türkçe) 1280 px", "main", true);
    const raf = await bolumNo(SUBE_TR, "1. bölüm");
    await tm.s.click(`[data-depo-bolumu='${raf}'] [data-bolum-arsiv='arsivle']`);
    await tm.s.waitForSelector("dialog[open]");
    denetle(/henüz bir bölümde sayılmadı|Stok değişmez/.test(await metinOf(tm.s, "dialog[open]")), "arşivlemeden önce ne olacağı yazar");
    await ekran(tm.s, "8-arsiv-sorusu-1280-koyu-tr", false);

    console.log("9. Bölümü olmayan iç depo (Türkçe, 320 px)");
    await sql`UPDATE branches SET features = array_append(features, 'icdepo') WHERE id = ${SUBE_TR}`;
    const [{ id: depo }] = await sql<{ id: number }[]>`INSERT INTO magaza_depolari (branch_id, ad) VALUES (${SUBE_TR}, 'Main stok') RETURNING id`;
    const depoBolumu = async (yer: number, ad: string) => (await sql<{ id: number }[]>`SELECT id FROM magaza_depo_bolumleri WHERE depo_id = ${yer} AND ad = ${ad}`)[0]?.id;
    /** Bölümü formda seçer, okutur, bitirir, onaylar, kasada uygulatır */
    const depoSay = async (sec: string, bolum: string, kez: number, toplam: number, ad?: string) => {
      await git(t.s, `${SAYIM}/yeni`);
      await t.s.selectOption("#sayim-yer", String(depo));
      await t.s.click(sec);
      if (ad) {
        denetle(await t.s.isChecked("[data-kapsam-secenegi='bolum'] input"), `${bolum}: bölüm sayımı seçili`);
        await duzen(t.s, `İç depoda sayım aç, ${bolum} 320 px`, "main form", true);
        await ekran(t.s, ad);
      }
      const no = await formdanAc(t.s);
      denetle((await simdikiBolum(t.s)).includes(bolum), `${bolum} seçili`);
      await okut(t.s, kodOf(0), kez);
      await bosKuyruk(t.s);
      await bitirVeOnayla(t.s, tm.s, kasaTr, no, []);
      // Bulunamayan 1 adet: deponun toplamı ancak "Yalnız bu bölümlerde sıfırla" ile düşer
      if (await varMi(tm.s, "[data-yanit='sifirla']")) await tm.s.click("[data-yanit='sifirla']");
      // Ürün öteki bölümde de kayıtlı ve toplam artıyor: "Baktım" (eski kural)
      for (const ad of ["baska", "azalan"]) if (await varMi(tm.s, `[data-onay-isareti='${ad}']`)) await tm.s.click(`[data-onay-isareti='${ad}']`);
      await uygula(tm.s, kasaTr, no);
      await kasaTr.ozet();
      denetle(kasaTr.stok(depo, v.urunTr) === toplam, `${bolum} ${kez} sayıldı: Main stok ${toplam} (${kasaTr.stok(depo, v.urunTr)})`);
    };
    await depoSay("[data-yeni-numara='1']", "1. bölüm", 5, 5, "9-ic-depo-ilk-320-koyu-tr");
    await depoSay("[data-yeni-bolum-ekle='2']", "2. bölüm", 4, 9, "9-ic-depo-ikinci-320-koyu-tr");
    const depodaIki = await depoBolumu(depo, "2. bölüm");
    await depoSay(`[data-sayilacak-bolum='${depodaIki}']`, "2. bölüm", 3, 8);
    denetle((await sql`SELECT 1 FROM magaza_depo_bolumleri WHERE depo_id = ${depo}`).length === 2, "depoda iki bölüm, numara yinelenmedi");
    await git(tm.s, `${OZET}?yer=${depo}`);
    const depoSatiri = await tm.s.evaluate(() => document.querySelector("[data-stok-satiri]")?.textContent ?? "");
    denetle(/1\. bölüm 5, 2\. bölüm 3\s*8 adet/.test(depoSatiri), `Stok özeti bölüm bölüm yazar (${depoSatiri})`);
    await ekran(tm.s, "9-stok-ozeti-1280-koyu-tr");

    console.log("10. Bölümü olmayan iç depoya mal kabul (Türkçe, 320 px)");
    const [{ id: arka }] = await sql<{ id: number }[]>`INSERT INTO magaza_depolari (branch_id, ad) VALUES (${SUBE_TR}, 'Arka depo') RETURNING id`;
    await git(t.s, "/panel/magaza/mal-kabul/yeni");
    await t.s.click("[data-fis-ac-formu] input[value='ithalat']");
    await t.s.fill("#fis-belge-no", "KNT-1");
    await t.s.selectOption("#fis-yer", String(arka));
    denetle(/1\. bölüm[\s\S]*2\. bölüm[\s\S]*3\. bölüm/.test(await metinOf(t.s, "#fis-bolum")), "mal kabulde de üç hazır bölüm");
    await t.s.selectOption("#fis-bolum", "yeni-1");
    await duzen(t.s, "Mal kabul aç 320 px", "[data-fis-ac-formu]", true);
    await ekran(t.s, "10-mal-kabul-ac-320-koyu-tr");
    await t.s.click("[data-fis-ac]");
    await t.s.waitForURL(/\/mal-kabul\/\d+$/, { timeout: SURE });
    await hazir(t.s);
    const fis = belgeNo(t.s);
    denetle(/1\. bölüm/.test(await simdikiBolum(t.s)), "seçilen bölümle açıldı");
    await okut(t.s, kodOf(0), 2);
    await bolumEkle(t.s, "2. bölüm");
    await okut(t.s, kodOf(0), 1);
    await bosKuyruk(t.s);
    denetle(JSON.stringify(await okutulan(fis)) === JSON.stringify({ "1. bölüm": 2, "2. bölüm": 1 }), `mal kabulün okutmaları bölümlerinde (${JSON.stringify(await okutulan(fis))})`);
    await duzen(t.s, "Mal kabul ekranı 320 px", "[data-sayim-ekrani]", true);
    await ekran(t.s, "10-mal-kabul-320-koyu-tr");
  } catch (e) {
    hatalar.push(e instanceof Error ? e.message : String(e));
    console.error(e);
  } finally {
    await tarayici.close().catch(() => {});
    if (sunucu) await sunucuyuKapat(sunucu);
    await sql.end();
    await db.$client.end();
  }
  console.log(hatalar.length ? `\n${hatalar.length} HATA:\n- ${hatalar.join("\n- ")}` : "\nHepsi geçti.");
  process.exit(hatalar.length ? 1 : 0);
}

void main();
