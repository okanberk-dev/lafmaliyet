/**
 * Bölüm adlarının ve Mağaza'nın bölüm sayımının gerçek tarayıcı denemesi (docs/MAGAZA-STOK.md §16 › Bölüm adları, Mağaza'nın
 * bölümleri). Deponun bölüm sayımı magaza-bolum-sayimi-e2e.ts'tedir; kasa burada da zamanlı benzetimle öykünülür
 * (tests/helpers/zamanli-kasa.ts). İki mağazada da İç depolar kapalı.
 *
 * 1. Bölümü olmayan mağazada personel (390 px) bölüm sayımını seçer: ad alanı kendiliğinden açıktır, yazdığı ad eklenir ve seçilir;
 *    aynı ad başka yazımla yeniden açılmaz, benzeyen ad sorulur. Eski raf notları ad olarak önerilir.
 * 2. Sayarken: bağlantı kesikken yazılan ad hemen şimdiki bölüm olur, okutmalar bağlantı gelince o bölüme yazılır. Ad alanı açıkken
 *    okutulan barkod ne ad olur ne okutma. Kamera penceresinde yeni bölüm, gösterilen kod ona yazılır.
 * 3. Yetkili (1280 px) sayarken adı değiştirir; telefonda yeni ad görünür.
 * 4. Onay: mağazanın toplamı bölümlerin toplamıdır. Satıştan sonra Stok özeti çıkanı bölümü bilinmeyen diye yazar, "Bölümsüz" yazmaz.
 * 5. Yalnız bir bölüm yeniden sayılır: öbürleri olduğu gibi kalır, satılan yeniden düşülmez.
 * 6. Mağazanın bölümleri sayfası (320 ve 1280 px): ekle, adını değiştir, arşivle, geri al, "Bu bölümü say".
 * 7. Yakında tam sayılmış mağazada tam sayım seçilince uyarı ve bölüm sayımına geçiş.
 * Ad yazılırken okutulan kod ada girmez, yazılan kalır (sayım açarken, sayarken, bölümler sayfasında); yazılıp eklenmemiş ad sayım açılırken
 * eklenir. Sunucu canlıdaki gibi UTC'de çalışır, saatler mağazanınkidir.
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
  const simdikiBolum = (s: Sayfa) => metinOf(s, "[data-bolum-secici]");
  /** Şimdiki bölümün listesinden yeni ad */
  const adAlani = async (s: Sayfa) => {
    await s.click("[data-bolum-secici]");
    await s.click("dialog[open] [data-yeni-bolum-ac]");
    await s.waitForSelector("dialog[open] [data-bolumun-adi]");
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
    await p.s.click("[data-kapsam-secenegi='bolum'] input");
    await p.s.waitForSelector("[data-yeni-bolum-formu] [data-bolumun-adi]");
    denetle(/no sections yet/.test(await metinOf(p.s, "[data-bolum-secimi]")), "ad alanı kendiliğinden açık, ne yazılacağı yazılı");
    denetle(/Counting a section with the same name again only changes that section's amount/.test(await metinOf(p.s, "[data-bolum-kurali]")), "kural tek cümle");
    denetle(/Shelf by the door/.test(await metinOf(p.s, "[data-raf-notu-onerileri]")), "eski raf notu ad olarak önerilir");
    await duzen(p.s, "Bölümü olmayan mağaza 390 px", "main form");
    await ekran(p.s, "1-ilk-bolum-390-acik-en");
    await p.s.fill("[data-bolumun-adi]", "Aisle 1");
    await p.s.keyboard.type(kodOf(1), { delay: 4 });
    await p.s.keyboard.press("Enter");
    await bekle(async () => /was not added to the name/.test(await metinOf(p.s, "[data-yeni-bolum-formu]")), 15_000, "ad yazılırken okutulan kod söylenmedi");
    denetle((await p.s.inputValue("[data-bolumun-adi]")) === "Aisle 1" && (await p.s.$$("[data-sayilacak-bolum]")).length === 0, "ad yazılırken okutulan kod ada girmez, yazılan kalır");
    await ekran(p.s, "1-okutma-ada-girmez-390-acik-en");
    await p.s.click("[data-ekle-ve-sec]");
    await p.s.waitForSelector("[data-sayilacak-bolum]:checked", { timeout: SURE });
    const koridor = await bolumNo(SUBE, "Aisle 1");
    denetle((await ozellikOf(p.s, "[data-sayilacak-bolum]:checked", "data-sayilacak-bolum")) === String(koridor), "yeni bölüm eklendi ve işaretlendi");
    await p.s.click("[data-yeni-bolum-ac]");
    await p.s.fill("[data-bolumun-adi]", "  AISLE   1 ");
    await p.s.click("[data-ekle-ve-sec]");
    await p.s.waitForSelector("[data-yeni-bolum-formu]", { state: "detached" });
    denetle((await p.s.$$("[data-sayilacak-bolum]")).length === 1, "aynı ad başka yazımla yeniden açılmaz");
    await p.s.click("[data-yeni-bolum-ac]");
    await p.s.fill("[data-bolumun-adi]", "Aisle-1");
    await p.s.click("[data-ekle-ve-sec]");
    await p.s.waitForSelector("[data-bolum-adi-sorusu='benzer']");
    denetle(/Did you mean “Aisle 1”/.test(await metinOf(p.s, "[data-bolum-adi-sorusu]")), "benzeyen ad sorulur");
    await duzen(p.s, "Benzeyen ad sorusu 390 px", "main form");
    await ekran(p.s, "1-benzer-ad-390-acik-en");
    await p.s.click("[data-ad-evet]");
    await p.s.waitForSelector("[data-yeni-bolum-formu]", { state: "detached" });
    denetle((await p.s.$$("[data-sayilacak-bolum]")).length === 1 && !(await bolumNo(SUBE, "Aisle-1")), "evet deyince yeni bölüm açılmaz");
    await p.s.click("main form button[type='submit']");
    await p.s.waitForURL(/\/sayim\/\d+$/, { timeout: SURE });
    const id = belgeNo(p.s);
    await hazir(p.s);

    console.log("2. Sayarken yeni ad (personel, 390 px)");
    denetle(/Aisle 1/.test(await simdikiBolum(p.s)), "tek bölüm kendiliğinden seçili");
    await okut(p.s, kodOf(0), 5);
    await adAlani(p.s);
    const cizim = await p.s.evaluate(() => window.__sayimCizim?.length ?? 0);
    await p.s.keyboard.type(kodOf(1), { delay: 4 });
    await p.s.keyboard.press("Enter");
    await p.s.waitForSelector("dialog[open] [data-bolum-adi-hatasi]");
    denetle((await p.s.inputValue("dialog[open] [data-bolumun-adi]")) === "" && (await p.s.evaluate(() => window.__sayimCizim?.length ?? 0)) === cizim, "ad alanına okutulan barkod ne ad olur ne okutma");
    await duzen(p.s, "Sayarken ad alanı 390 px", "dialog[open]");
    await ekran(p.s, "2-barkod-ad-olmaz-390-acik-en", false);
    await p.baglam.setOffline(true);
    await p.s.fill("dialog[open] [data-bolumun-adi]", "Behind the till");
    await p.s.click("dialog[open] [data-ekle-ve-sec]");
    await bekle(async () => /Behind the till/.test(await simdikiBolum(p.s)) && !(await varMi(p.s, "dialog[open]")), 15_000, "bağlantısız yazılan ad seçilmedi");
    await okut(p.s, kodOf(0), 4);
    await okut(p.s, kodOf(1), 2);
    denetle(!(await bolumNo(SUBE, "Behind the till")) && (await bekleyen(p.s)) > 0, "bağlantı yokken okutmalar telefonda bekler");
    denetle(/will be saved when the connection is back/.test(await metinOf(p.s, "[data-sayim-ekrani]")), "adın bağlantı gelince kaydedileceği yazar");
    await ekran(p.s, "2-baglantisiz-390-acik-en");
    await p.baglam.setOffline(false);
    await p.s.evaluate(() => window.dispatchEvent(new Event("online")));
    await bosKuyruk(p.s);
    denetle(JSON.stringify(await okutulan(id)) === JSON.stringify({ "Aisle 1": 5, "Behind the till": 6 }), `okutmalar kendi bölümünde (${JSON.stringify(await okutulan(id))})`);
    const kasaArkasi = await bolumNo(SUBE, "Behind the till");
    await bekle(async () => (await ozellikOf(p.s, "[data-bolum-secici]", "data-bolum-secici")) === String(kasaArkasi), 15_000, "seçim sunucunun numarasına geçmedi");
    // Formdan gelinen sayfada kamera için sayfa bir kez yenilenir, pencere kendiliğinden açılıp dokunuş bekler
    await p.s.click("[data-kamera-dugmesi]");
    await p.s.waitForSelector("[data-kamera-penceresi][data-durum='dokunus'], [data-kamera-penceresi][data-durum='canli']", { timeout: SURE });
    if (await varMi(p.s, "[data-kamera-baslat]")) await p.s.click("[data-kamera-baslat]");
    await p.s.waitForSelector("[data-kamera-penceresi][data-durum='canli']", { timeout: SURE });
    denetle(/Behind the till/.test(await metinOf(p.s, "[data-kamera-secim]")), "sayfa yenilenince yazılan bölüm seçili kalır");
    await p.s.click("[data-kamera-secim]");
    await p.s.click("[data-kamera-secim-listesi] [data-yeni-bolum-ac]");
    await duzen(p.s, "Kamerada ad alanı 390 px", "[data-kamera-secim-listesi]");
    await ekran(p.s, "2-kamera-yeni-bolum-390-en", false);
    await p.s.fill("[data-kamera-secim-listesi] [data-bolumun-adi]", "Window");
    await p.s.click("[data-kamera-secim-listesi] [data-ekle-ve-sec]");
    await bekle(async () => /Window/.test(await metinOf(p.s, "[data-kamera-secim]")) && !(await varMi(p.s, "[data-kamera-secim-listesi]")), 15_000, "kamerada yeni bölüm seçilmedi");
    await p.s.waitForSelector("[data-kamera-penceresi][data-durum='canli']", { timeout: 15_000 });
    await p.s.evaluate((k) => void (window.__kamera!.kod = k), kodOf(1));
    await p.s.waitForFunction((k) => document.querySelector("[data-kamera-kod]")?.getAttribute("data-kamera-kod") === k, kodOf(1), { timeout: 20_000 });
    await p.s.evaluate(() => void (window.__kamera!.kod = null));
    await ekran(p.s, "2-kamera-390-en", false);
    await p.s.click("[data-kamera-kapat]");
    await bosKuyruk(p.s);
    denetle((await okutulan(id)).Window === 1, "kamerayla okutulan yeni bölüme yazıldı");

    console.log("3. Sayarken ad düzeltme (yetkili, 1280 px)");
    const m = await oturumlu(v.mudur, BILGISAYAR);
    await git(m.s, `${SAYIM}/${id}`);
    await hazir(m.s);
    const cam = await bolumNo(SUBE, "Window");
    if (await varMi(m.s, "[data-bolum-secici]")) await m.s.click("[data-bolum-secici]");
    await m.s.click(`[data-bolum-kalemi='${cam}']`);
    await m.s.waitForSelector(`[data-bolum-adi-duzelt='${cam}']`);
    await m.s.fill("[data-bolum-adi-duzelt] [data-bolumun-adi]", "Front window");
    await ekran(m.s, "3-ad-duzelt-1280-acik-en", false);
    await m.s.click("[data-ad-kaydet]");
    await bekle(async () => (await bolumNo(SUBE, "Front window")) === cam, 15_000, "ad değişmedi");
    await git(p.s, `${SAYIM}/${id}`);
    await hazir(p.s);
    await bekle(async () => /Front window/.test(await metinOf(p.s, "[data-sayilan-bolumler]")), 15_000, "telefonda yeni ad görünmedi");
    denetle(!(await varMi(p.s, "[data-bolum-kalemi]")), "personelde ad düzeltme yok");
    await duzen(p.s, "Sayım ekranı 390 px", "[data-sayim-ekrani]");
    await ekran(p.s, "3-sayim-390-acik-en");

    console.log("4. Onay ve Stok özeti (yetkili, 1280 px)");
    await bitirVeOnayla(p.s, m.s, kasa, id, []);
    denetle(!/No section/.test(await metinOf(m.s, "[data-bolum-onay-paneli]")), "mağazanın onayında \"No section\" yazmaz");
    await duzen(m.s, "Onay 1280 px", "[data-bolum-onay-paneli]");
    await ekran(m.s, "4-onay-1280-acik-en");
    if (await m.s.isDisabled("[data-onayla]")) {
      console.log(`    onay engeli: ${await ozellikOf(m.s, "[data-onay-engeli]", "data-onay-engeli")}`);
      for (const y of ["[data-yanit='eksik']", "[data-yanit='sifirla']"]) if (await varMi(m.s, y)) await m.s.click(y);
    }
    await uygula(m.s, kasa, id);
    denetle(kasa.stok(null, havlu) === 9 && JSON.stringify(await kayit(havlu)) === JSON.stringify({ "Aisle 1": 5, "Behind the till": 4 }), `havlu 5 + 4 = 9 (${kasa.stok(null, havlu)}, ${JSON.stringify(await kayit(havlu))})`);
    denetle(kasa.stok(null, kavanoz) === 3, `kavanoz 2 + 1 = 3 (${kasa.stok(null, kavanoz)})`);
    kasa.oyna(null, havlu, Date.now(), -2);
    await kasa.ozet();
    await git(m.s, OZET);
    const satir = await m.s.evaluate((ad) => [...document.querySelectorAll("[data-stok-satiri]")].find((x) => x.textContent?.includes(ad))?.textContent ?? "", URUNLER[0]);
    denetle(/Aisle 1: 5/.test(satir) && /Behind the till: 4/.test(satir) && /2/.test(satir) && /not known from which section/.test(satir) && !/No section/.test(satir), `çıkan mal bölümü bilinmeyen diye yazar (${satir})`);
    await duzen(m.s, "Stok özeti 1280 px", "[data-stok-ozeti]");
    await ekran(m.s, "4-stok-ozeti-1280-acik-en");

    console.log("5. Yalnız bir bölüm yeniden sayılır");
    await git(p.s, `${SAYIM}/yeni`);
    await p.s.waitForSelector("[data-sayilacak-bolumler]");
    denetle(await p.s.isChecked("[data-kapsam-secenegi='bolum'] input"), "bölümü olan mağazada bölüm sayımı önde gelir");
    denetle(/Last count/.test(await metinOf(p.s, "[data-sayilacak-bolumler]")) && !/\d+ pieces/.test(await metinOf(p.s, "[data-sayilacak-bolumler]")), "bölümün son sayım günü yazar, adedi yazmaz");
    await duzen(p.s, "Kayıtlı bölümlerle aç 390 px", "main form");
    await ekran(p.s, "5-ac-390-acik-en");
    await p.s.click(`[data-sayilacak-bolum='${koridor}']`);
    await p.s.click("main form button[type='submit']");
    await p.s.waitForURL(/\/sayim\/\d+$/, { timeout: SURE });
    const ikinci = belgeNo(p.s);
    await hazir(p.s);
    // Koridor 1'den iki havlu satılmıştı: orada 3 bulunur
    await okut(p.s, kodOf(0), 3);
    await bosKuyruk(p.s);
    await bitirVeOnayla(p.s, m.s, kasa, ikinci, []);
    await duzen(m.s, "İkinci onay 1280 px", "[data-bolum-onay-paneli]");
    await ekran(m.s, "5-onay-1280-acik-en");
    if (await m.s.isDisabled("[data-onayla]")) console.log(`    onay engeli: ${await ozellikOf(m.s, "[data-onay-engeli]", "data-onay-engeli")}`);
    await uygula(m.s, kasa, ikinci);
    denetle(kasa.stok(null, havlu) === 7 && JSON.stringify(await kayit(havlu)) === JSON.stringify({ "Aisle 1": 3, "Behind the till": 4 }), `satılan yeniden düşülmez, toplam 3 + 4 = 7 (${kasa.stok(null, havlu)}, ${JSON.stringify(await kayit(havlu))})`);
    denetle(kasa.stok(null, kavanoz) === 3, "sayılmayan bölümler olduğu gibi kalır");
    await kasa.ozet();

    console.log("6. Mağazanın bölümleri (yetkili, 1280 px)");
    await git(m.s, BOLUMLER);
    await m.s.waitForSelector("[data-depo-bolumu]");
    await m.s.fill("[data-yeni-bolum]", "Back corridor by the fitting rooms");
    await m.s.click("[data-bolum-ekle]");
    await bekle(async () => !!(await bolumNo(SUBE, "Back corridor by the fitting rooms")) && /Back corridor/.test(await metinOf(m.s, "main")), 15_000, "sayfada bölüm eklenmedi");
    await m.s.click(`[data-depo-bolumu='${kasaArkasi}'] [data-bolum-duzenle]`);
    await m.s.fill("[data-bolum-adi]", "Till");
    await m.s.click(`[data-depo-bolumu='${kasaArkasi}'] button[type='submit']`);
    await bekle(async () => (await bolumNo(SUBE, "Till")) === kasaArkasi, 15_000, "sayfada ad değişmedi");
    await bekle(async () => /Till/.test(await metinOf(m.s, `[data-depo-bolumu='${kasaArkasi}']`)), 15_000, "yeni ad sayfada görünmedi");
    await duzen(m.s, "Mağazanın bölümleri 1280 px", "main");
    await ekran(m.s, "6-bolumler-1280-acik-en");
    denetle((await ozellikOf(m.s, `[data-bolumu-say='${koridor}']`, "href"))?.startsWith(`${SAYIM}/yeni?`) === true, "Bu bölümü say, sayım açmaya gider");
    await m.s.click(`[data-bolumu-say='${koridor}']`);
    await m.s.waitForSelector(`[data-sayilacak-bolum='${koridor}']:checked`, { timeout: SURE });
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
    await b.okutmalariYaz(v.mudur, tam, { cihaz: "telefon-wanjiru-1", cihazAdi: "Zebra 2", gonderim: an, olaylar: [{ id: randomUUID(), zaman: an, adet: 7, urunId: havlu, bolumId: koridor }, { id: randomUUID(), zaman: an, adet: 3, urunId: kavanoz, bolumId: koridor }] }, db);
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
    // Yazılıp "Ekle ve seç"e basılmamış ad sayım açılırken kaybolmaz
    await m.s.click("[data-yeni-bolum-ac]");
    await m.s.fill("[data-bolumun-adi]", "Mirror wall");
    await m.s.click("main form button[type='submit']");
    await m.s.waitForURL(/\/sayim\/\d+$/, { timeout: SURE });
    await hazir(m.s);
    denetle(!!(await bolumNo(SUBE, "Mirror wall")) && /Mirror wall/.test(await simdikiBolum(m.s)), "yazılıp eklenmemiş ad sayım açılırken eklenir ve sayılır");
    await b.belgeyiIptalEt(v.mudur, belgeNo(m.s), "Deneme", db);

    console.log("8. Türkçe mağaza, koyu görünüm (320 px ve 1280 px)");
    const t = await oturumlu(v.tr, telefon(320, { colorScheme: "dark", locale: "tr-TR" }));
    await git(t.s, `${SAYIM}/yeni`);
    await t.s.click("[data-kapsam-secenegi='bolum'] input");
    await t.s.waitForSelector("[data-raf-notu-onerileri] button");
    await duzen(t.s, "Bölümü olmayan mağaza (Türkçe) 320 px", "main form", true);
    await ekran(t.s, "8-ilk-bolum-320-koyu-tr");
    await t.s.click("[data-raf-notu-onerileri] button");
    await t.s.waitForSelector("[data-sayilacak-bolum]:checked", { timeout: SURE });
    denetle(!!(await bolumNo(SUBE_TR, "Kapı yanı raf")), "öneriye basınca bölüm açılır ve seçilir");
    await t.s.click("main form button[type='submit']");
    await t.s.waitForURL(/\/sayim\/\d+$/, { timeout: SURE });
    const tr = belgeNo(t.s);
    await hazir(t.s);
    await okut(t.s, kodOf(0), 6);
    await t.s.click("[data-bolum-secici]");
    await t.s.waitForSelector("dialog[open] [data-bolum-listesi]");
    await duzen(t.s, "Bölüm listesi (Türkçe) 320 px", "dialog[open]", true);
    await ekran(t.s, "8-bolum-listesi-320-koyu-tr", false);
    await t.s.click("dialog[open] [data-yeni-bolum-ac]");
    await t.s.fill("dialog[open] [data-bolumun-adi]", "KAPI YANI RAF");
    await t.s.click("dialog[open] [data-ekle-ve-sec]");
    await bekle(async () => !(await varMi(t.s, "dialog[open]")), 15_000, "var olan ad seçilmedi");
    denetle((await sql`SELECT 1 FROM magaza_depo_bolumleri WHERE branch_id = ${SUBE_TR}`).length === 1, "büyük harfle yazılan ad aynı bölümdür");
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
    const raf = await bolumNo(SUBE_TR, "Kapı yanı raf");
    await tm.s.click(`[data-depo-bolumu='${raf}'] [data-bolum-arsiv='arsivle']`);
    await tm.s.waitForSelector("dialog[open]");
    denetle(/henüz bir bölümde sayılmadı|Stok değişmez/.test(await metinOf(tm.s, "dialog[open]")), "arşivlemeden önce ne olacağı yazar");
    await ekran(tm.s, "8-arsiv-sorusu-1280-koyu-tr", false);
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
