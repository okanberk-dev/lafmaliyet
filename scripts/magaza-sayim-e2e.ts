/**
 * Mağaza sayımının gerçek tarayıcı denemesi ve ölçümü (KP-48a; docs/MAGAZA-STOK.md › Telefonun okutma ucu › Ölçüm).
 * Panelin derlenmiş hali (`next build`) kendi portunda ve kendi veritabanında açılır; Chromium (Playwright) iki telefonla sayar:
 *
 * 1. Müdür (390 px) Sayımlar'dan "Start a count" ile tam sayım açar; ekranlar şubenin dilinde (İngilizce, Türkçe harf yok).
 * 2. Personel (320 px) aynı sayımı açar: 3.500 ürünlük sözlük iner; klavye gibi okuyucu öykünmesiyle (tuş aralığı 5 ms + Enter)
 *    okutur. Okutmadan satıra süre: Enter'ın keydown anından sayım satırının çizildiği ana (ekranın `__sayimCizim` damgası,
 *    useLayoutEffect) p50 / p95 / en çok; 4x CPU yavaşlatmasıyla (Emulation.setCPUThrottlingRate) ve onsuz.
 * 3. İki telefon aynı ürünü sayar: toplam ikisinin (uçtan ve veritabanından).
 * 4. Çevrimdışı: personel bağlantıyı keser, okutur (kuyrukta bekler), sunucu durur, yeniden açılır (yeni sürüm), sayfa yenilenir:
 *    kuyruk IndexedDB'den döner ve tek gönderimle boşalır; her okutma veritabanında bir kez.
 * 5. Düzen: 320 px, 390 px ve 1280 px'te yatay taşma yok; sayım ekranının dokunmatik hedefleri en az 44 px.
 * 6. Kör sayım: kasanın stok özeti (ayırt edici bakiyeler) veritabanındayken personel ve müdürün sayım sayfası (HTML ve RSC
 *    yükü), uçları ve sözlüğü o sayıları ve beklenen/fark anahtarını taşımaz.
 * 7. İnceleme düzeltmeleri: (a) yazılan gönderimin yanıtı kaybolur, telefon yeniden gönderir ("yinelenen"): ekrandaki ürün
 *    toplamı ve ilerleme sunucuyla aynı; (b) DataWedge'in dize biçimi Bölüm ve adet kutusu odaktayken okutma sayılır, kutuya
 *    yazılmaz; (c) sayım sürerken katalogda karşılığı oluşan barkod sözlük yenilenince adıyla görünür; (d) kapanan sayımın
 *    telefonda kalan okutmaları Sayımlar'da "yazılamadı" diye görünür, (e) başka hesabın bekleyen okutmaları sayısıyla görünür,
 *    o kişinin adına yazılmaz, sahibi girince gider; (f) sekme başlığı şubenin dilinde; (g) iki cihaz farklı ürün sayar, sayfa
 *    yenilenmez: telefonun ilerlemesi sunucunun özetiyle (bütün cihazlar) aynı.
 *
 *   createdb lm_sayim_e2e
 *   DATABASE_URL=postgres://localhost/lm_sayim_e2e npm run build        # göçler ve başlangıç verisi (yerel)
 *   E2E_DATABASE_URL=postgres://localhost/lm_sayim_e2e npx tsx scripts/magaza-sayim-e2e.ts
 *
 * Seçenekler (ortam): E2E_PORT (3917), E2E_EKRAN (ekran görüntülerinin klasörü; verilmezse alınmaz), E2E_OKUTMA (ölçümde okutma
 * sayısı, 80). Playwright panelin bağımlılığı değil: projede yoksa NODE_PATH'teki kurulum kullanılır. Neden `npm test`'te değil:
 * derleme, tarayıcı ve gerçek zaman ister (yük altındaki makinede ölçüm oynar). Saf kurallar tests/magaza-sayim.test.ts, uçlar
 * tests/magaza-sayim-db.test.ts.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import postgres from "postgres";

import { yalnizBuAdres } from "../src/server/db/adres";
import { isLocalDbUrl } from "./test-db";

const root = process.cwd();
const yukle = createRequire(join(root, "package.json"));

const DB_URL = process.env.E2E_DATABASE_URL?.trim();
const PORT = Number(process.env.E2E_PORT ?? 3917);
const BASE = `http://localhost:${PORT}`;
const EKRAN = process.env.E2E_EKRAN?.trim() || null;
const OKUTMA_SAYISI = Number(process.env.E2E_OKUTMA ?? 80);
const URUN_SAYISI = 3_500;
const SUBE = "e2e-nairobi";
const SAYIM_YOLU = "/panel/magaza/sayim";
/** Kasanın stok özetine yazılan ayırt edici bakiyeler (kör sayım denetimi) */
const KOR_SAYILAR = [987_654, 987_655, 987_656];

// ── Kullanılan kadarının tipi (Playwright panelin bağımlılığı değil) ─────────────────────────────────────────────

interface Cdp {
  send(yontem: string, parametre?: Record<string, unknown>): Promise<unknown>;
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
  goto(url: string, o?: Record<string, unknown>): Promise<unknown>;
  reload(o?: Record<string, unknown>): Promise<unknown>;
  url(): string;
  evaluate<T, A = undefined>(f: (a: A) => T | Promise<T>, a?: A): Promise<T>;
  waitForFunction<A>(f: (a: A) => unknown, a?: A, o?: Record<string, unknown>): Promise<unknown>;
  waitForURL(re: RegExp, o?: Record<string, unknown>): Promise<void>;
  waitForSelector(s: string, o?: Record<string, unknown>): Promise<unknown>;
  click(s: string): Promise<void>;
  getByRole(rol: string, o: Record<string, unknown>): { click(): Promise<void>; first(): { click(): Promise<void> } };
  keyboard: { type(t: string, o?: { delay?: number }): Promise<void>; press(k: string): Promise<void>; insertText(t: string): Promise<void> };
  title(): Promise<string>;
  fill(s: string, v: string): Promise<void>;
  focus(s: string): Promise<void>;
  screenshot(o: Record<string, unknown>): Promise<unknown>;
  setViewportSize(v: { width: number; height: number }): Promise<void>;
  addInitScript(f: () => void): Promise<void>;
  on(olay: "response", f: (r: { url(): string; status(): number; request(): { method(): string } }) => void): void;
  route(desen: string, f: (r: { abort(): Promise<void>; fetch(): Promise<unknown>; continue(): Promise<void> }) => void): Promise<void>;
  unroute(desen: string): Promise<void>;
  on(olay: "pageerror", f: (e: Error) => void): void;
  $$(s: string): Promise<Oge[]>;
  close(): Promise<void>;
}
interface Baglam {
  newPage(): Promise<Sayfa>;
  newCDPSession(p: Sayfa): Promise<Cdp>;
  addCookies(c: Record<string, unknown>[]): Promise<void>;
  setOffline(v: boolean): Promise<void>;
  close(): Promise<void>;
}
interface Tarayici {
  newContext(o?: Record<string, unknown>): Promise<Baglam>;
  close(): Promise<void>;
  version(): string;
}

declare global {
  interface Window {
    __enterAnlari?: number[];
    __uzunIsler?: number[];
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
const barkodOf = (i: number) => ean13(`629${String(i).padStart(9, "0")}`);

function yuzdelik(xs: number[], p: number): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
}
const yuvarla = (n: number) => Math.round(n * 10) / 10;

async function bekle(kosul: () => Promise<boolean>, ms: number, ad: string): Promise<void> {
  const son = Date.now() + ms;
  while (Date.now() < son) {
    if (await kosul().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Beklenen olmadı: ${ad}`);
}

// ── Veri ───────────────────────────────────────────────────────────────────────────────────────────────────────

interface Kisi {
  id: number;
  name: string;
  role: "manager" | "staff";
  sv: number;
}

async function hazirla(sql: postgres.Sql): Promise<{ mudur: Kisi; personel: Kisi; ortakBarkod: string }> {
  // Yeniden koşulabilir: önceki denemenin şubesi ve kişileri silinir. Belgeye bağlı tablolar (cihazlar, Bitir'in satırları,
  // okutmalar) belgeden önce silinir; yabancı anahtar silmeyi kısıtlar (tests/magaza-sayim-onay.test.ts denetler)
  await sql`DELETE FROM magaza_stok_bolum_hareketleri WHERE belge_id IN (SELECT id FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE})`;
  await sql`DELETE FROM magaza_stok_cihazlari WHERE belge_id IN (SELECT id FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE})`;
  await sql`DELETE FROM magaza_stok_belge_satirlari WHERE belge_id IN (SELECT id FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE})`;
  await sql`DELETE FROM magaza_stok_okutmalari WHERE belge_id IN (SELECT id FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE})`;
  await sql`DELETE FROM magaza_stok_raf_kayitlari WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM magaza_stok_ozetleri WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM perakende_urunler WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM users WHERE email IN ('e2e-mudur@ornek.test', 'e2e-personel@ornek.test')`;
  await sql`DELETE FROM branches WHERE id = ${SUBE}`;
  await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order, country, currency, business_type, sector, locale, features)
            VALUES (${SUBE}, 'Nairobi E2E', 'fiziksel', 'asilpos', true, 40, 'KE', 'KES', 'perakende', 'ev_yasam', 'en', ${sql.array(["barkod", "varyant", "stok", "malkabul", "sayim"])})`;
  const kisi = async (name: string, email: string, role: Kisi["role"]): Promise<Kisi> => {
    const [r] = await sql<{ id: number; session_version: number }[]>`
      INSERT INTO users (name, email, role, branch_id, password_hash) VALUES (${name}, ${email}, ${role}, ${SUBE}, 'x') RETURNING id, session_version`;
    return { id: r.id, name, role, sv: r.session_version };
  };
  const mudur = await kisi("Wanjiru", "e2e-mudur@ornek.test", "manager");
  const personel = await kisi("Otieno", "e2e-personel@ornek.test", "staff");
  const kategoriler = ["Bedroom > Bed Linen", "Bedroom > Pillows", "Bathroom > Towels", "Kitchen > Cookware", "Living > Cushions", "Living > Rugs"];
  const satirlar = Array.from({ length: URUN_SAYISI }, (_, i) => ({
    branch_id: SUBE,
    ad: `Product ${String(i + 1).padStart(4, "0")} ${["Beige", "Grey", "White", "Blue"][i % 4]}`,
    barkod: barkodOf(i + 1),
    kategori_yolu: kategoriler[i % kategoriler.length],
    satis_birimi: i === 7 ? "metre" : "adet",
    fiyat: 100_00 + i,
  }));
  for (let i = 0; i < satirlar.length; i += 500) await sql`INSERT INTO perakende_urunler ${sql(satirlar.slice(i, i + 500))}`;
  // Kasanın stok özeti (gün sonu): ortak ürünün ve iki ürünün bakiyesi ayırt edici sayılarla. Kör sayım: bu sayılar sayım
  // sayfasının HTML'inde, RSC yükünde, uçlarda ve sözlükte görünmemeli (6. adım)
  const ozetli = await sql<{ id: number }[]>`SELECT id FROM perakende_urunler WHERE branch_id = ${SUBE} AND barkod IN (${barkodOf(42)}, ${barkodOf(100)}, ${barkodOf(3_000)}) ORDER BY id`;
  const bakiyeler = ozetli.map((x, i) => [x.id, KOR_SAYILAR[i]]);
  await sql`INSERT INTO magaza_stok_ozetleri (branch_id, egitim, an, neden, gun, bakiyeler, disarida, kasa_kimligi, anahtar)
            VALUES (${SUBE}, false, now(), 'gun_sonu', '2026-12-11', ${sql.json(bakiyeler)}, 0, 'KASA-e2e-nairobi', 'e2e-ozet-1')`;
  return { mudur, personel, ortakBarkod: barkodOf(42) };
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

async function sunucuHazir(): Promise<void> {
  await bekle(
    async () => {
      const r = await fetch(`${BASE}/giris`, { redirect: "manual" });
      return r.status < 500;
    },
    60_000,
    "sunucu açılmadı",
  );
}

async function sunucuyuKapat(p: ChildProcess): Promise<void> {
  if (p.exitCode !== null) return;
  await new Promise<void>((r) => {
    p.once("exit", () => r());
    p.kill("SIGTERM");
    setTimeout(() => p.kill("SIGKILL"), 5_000);
  });
}

// ── Tarayıcıda ──────────────────────────────────────────────────────────────────────────────────────────────────

const TELEFON = (w: number, h: number) => ({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "en-GB" });

async function oturumlu(tarayici: Tarayici, imzala: (k: Kisi) => Promise<string>, cerez: string, k: Kisi, o: Record<string, unknown>): Promise<{ baglam: Baglam; sayfa: Sayfa }> {
  const baglam = await tarayici.newContext(o);
  // Derlenmiş sunucu (production) çerezi `__Host-` önekiyle ve Secure ister; Chromium localhost'u güvenli sayar ve Secure çerezi
  // http://localhost'a da yollar (çerez https adresiyle kurulur: __Host- Domain'siz olmalı)
  const guvenli = cerez.startsWith("__Host-");
  await baglam.addCookies([{ name: cerez, value: await imzala(k), url: guvenli ? BASE.replace(/^http:/, "https:") : BASE, httpOnly: true, secure: guvenli, sameSite: "Lax" }]);
  const sayfa = await baglam.newPage();
  sayfa.on("pageerror", (e) => hatalar.push(`sayfa hatası (${k.name}): ${e.message}`));
  await sayfa.addInitScript(() => {
    window.__enterAnlari = [];
    window.__uzunIsler = [];
    try {
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) window.__uzunIsler!.push(e.duration);
      }).observe({ type: "longtask", buffered: true });
    } catch {
      // longtask desteklenmiyor
    }
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Enter") window.__enterAnlari!.push(performance.now());
      },
      { capture: true },
    );
  });
  return { baglam, sayfa };
}

/** Klavye gibi okuyucu: 5 ms aralıkla karakterler ve Enter */
async function okut(sayfa: Sayfa, kod: string): Promise<void> {
  const once = await sayfa.evaluate(() => window.__sayimCizim?.length ?? 0);
  await sayfa.keyboard.type(kod, { delay: 5 });
  await sayfa.keyboard.press("Enter");
  await sayfa.waitForFunction((n) => (window.__sayimCizim?.length ?? 0) > n, once, { timeout: 10_000 });
}

/** Son okutmanın Enter'dan satıra süresi (ms) */
async function sonSure(sayfa: Sayfa): Promise<number> {
  return sayfa.evaluate(() => {
    const c = window.__sayimCizim!;
    const e = window.__enterAnlari!;
    return c[c.length - 1].an - e[e.length - 1];
  });
}

async function bekleyen(sayfa: Sayfa): Promise<number> {
  return sayfa.evaluate(() => Number(document.querySelector("[data-kuyruk]")?.getAttribute("data-bekleyen") ?? -1));
}

async function duzen(sayfa: Sayfa, ad: string, dokunmatik = true): Promise<void> {
  const d = await sayfa.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  denetle(d.sw <= d.cw, `${ad}: yatay taşma yok (${d.sw} / ${d.cw} px)`);
  const kucuk: string[] = [];
  for (const o of await sayfa.$$("[data-sayim-ekrani] button, [data-sayim-ekrani] a, [data-sayim-ekrani] input:not([type=hidden]), [data-sayim-listesi] a, [data-telefondaki-kuyruklar] a")) {
    const k = await o.boundingBox();
    if (k && k.width > 0 && (k.height < 44 || k.width < 44)) kucuk.push(`${Math.round(k.width)}x${Math.round(k.height)}`);
  }
  // Fareli bilgisayarda panelin küçük düğmeleri (32 px) kuraldır; 44 px dokunmatik ekranda (pointer: coarse)
  if (dokunmatik) denetle(kucuk.length === 0, `${ad}: dokunmatik hedefler en az 44 px${kucuk.length ? ` (küçük: ${kucuk.join(", ")})` : ""}`);
}

async function ingilizce(sayfa: Sayfa, ad: string): Promise<void> {
  const metin = await sayfa.evaluate(() => (document.querySelector("[data-sayim-ekrani]") ?? document.querySelector("main [lang='en']"))?.textContent ?? "");
  const tr = metin.match(/[çğışöüÇĞİŞÖÜ]/g);
  denetle(metin.length > 20 && !tr, `${ad}: şubenin dilinde (İngilizce), Türkçe harf yok`);
}

async function ekran(sayfa: Sayfa, ad: string): Promise<void> {
  if (!EKRAN) return;
  await sayfa.screenshot({ path: join(EKRAN, `${ad}.png`), fullPage: true });
}

async function main() {
  if (!DB_URL) {
    console.error("E2E_DATABASE_URL tanımlı değil (bu bilgisayardaki, göçleri uygulanmış bir veritabanı).");
    process.exit(2);
  }
  if (!isLocalDbUrl(DB_URL)) {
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
  Object.assign(process.env, { AUTH_SECRET, NODE_ENV: "production" });
  const req = createRequire(join(root, "scripts/x.js"));
  const sOnly = req.resolve("server-only");
  req.cache[sOnly] = { id: sOnly, filename: sOnly, loaded: true, exports: {} } as unknown as NodeJS.Module;
  const session = (await import("../src/server/auth/session")) as typeof import("../src/server/auth/session");
  const imzala = (k: Kisi) => session.signSession({ sub: String(k.id), name: k.name, role: k.role, sv: k.sv });

  const sql = postgres(DB_URL, { max: 2, onnotice: () => {} });
  const env = { ...yalnizBuAdres(DB_URL), AUTH_SECRET, ADMIN_2FA_OPTIONAL: "1" };
  let sunucu: ChildProcess | null = null;
  const tarayici = await pw.chromium.launch();
  const olcum: Record<string, { p50: number; p95: number; enCok: number; n: number; uzunIs: number }> = {};
  try {
    console.log("Veri: şube, iki kişi ve 3.500 ürün");
    const { mudur, personel, ortakBarkod } = await hazirla(sql);
    sunucu = sunucuyuAc(env);
    await sunucuHazir();
    console.log(`Sunucu ${BASE}, Chromium ${tarayici.version()}`);

    // 1. Müdür sayım açar (390 px)
    console.log("1. Sayım aç (müdür, 390 px)");
    const m = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, mudur, TELEFON(390, 844));
    await m.sayfa.goto(`${BASE}${SAYIM_YOLU}`, { waitUntil: "networkidle" });
    await ingilizce(m.sayfa, "Sayımlar");
    await duzen(m.sayfa, "Sayımlar 390 px");
    await ekran(m.sayfa, "sayimlar-390");
    await m.sayfa.getByRole("link", { name: "Start a count" }).first().click();
    await m.sayfa.waitForURL(/\/panel\/magaza\/sayim\/yeni$/);
    await m.sayfa.waitForSelector("text=What will you count?");
    await ingilizce(m.sayfa, "Sayım aç");
    await duzen(m.sayfa, "Sayım aç 390 px");
    await ekran(m.sayfa, "sayim-ac-390");
    await m.sayfa.click("[data-kapsam-secenegi='tam'] input");
    await m.sayfa.getByRole("button", { name: "Start count" }).click();
    await m.sayfa.waitForURL(/\/panel\/magaza\/sayim\/\d+$/, { timeout: 20_000 });
    const belge = Number(/(\d+)$/.exec(m.sayfa.url())![1]);
    denetle(belge > 0, `sayım açıldı (#${belge})`);
    await m.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });

    // 2. Personel (320 px): sözlük ve ölçüm
    console.log("2. Okutmadan satıra (personel, 320 px, 3.500 ürünlük sözlük)");
    const p = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, personel, TELEFON(320, 640));
    await p.sayfa.goto(`${BASE}${SAYIM_YOLU}/${belge}`, { waitUntil: "networkidle" });
    await p.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
    await ingilizce(p.sayfa, "Sayım ekranı");
    const cdp = await p.baglam.newCDPSession(p.sayfa);
    // Ortak ürün personelde 3 kez (ölçümden önce)
    for (let i = 0; i < 3; i++) await okut(p.sayfa, ortakBarkod);
    for (const [ad, hiz] of [
      ["yavaşlatmasız", 1],
      ["4x CPU yavaşlatma", 4],
    ] as const) {
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: hiz });
      const sureler: number[] = [];
      await p.sayfa.evaluate(() => void (window.__uzunIsler!.length = 0));
      for (let i = 0; i < OKUTMA_SAYISI; i++) {
        // Ortak ürün dışında rastgele ürünler; arada tekrar (aynı ürünü yeniden saymak)
        const kod = barkodOf(100 + Math.floor(Math.random() * (URUN_SAYISI - 100)));
        await okut(p.sayfa, kod);
        sureler.push(await sonSure(p.sayfa));
      }
      const uzun = await p.sayfa.evaluate(() => window.__uzunIsler!.slice());
      olcum[ad] = { p50: yuvarla(yuzdelik(sureler, 50)), p95: yuvarla(yuzdelik(sureler, 95)), enCok: yuvarla(Math.max(...sureler)), n: sureler.length, uzunIs: yuvarla(Math.max(0, ...uzun)) };
      console.log(`  ${ad}: p50 ${olcum[ad].p50} ms, p95 ${olcum[ad].p95} ms, en çok ${olcum[ad].enCok} ms (${sureler.length} okutma); en uzun iş ${olcum[ad].uzunIs} ms (${uzun.length} uzun iş)`);
      denetle(olcum[ad].p95 <= 100, `${ad}: p95 ≤ 100 ms`);
    }
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    // Ekrandaki sayaç kuyruğa yazılmadan önce de 0 gösterebilir: asıl ölçü veritabanı
    const personelinSatiri = async () => Number((await sql<{ n: string }[]>`SELECT count(*) AS n FROM magaza_stok_okutmalari WHERE kisi_id = ${personel.id}`)[0].n);
    const beklenenSatir = 3 + 2 * OKUTMA_SAYISI;
    await bekle(async () => (await personelinSatiri()) >= beklenenSatir && (await bekleyen(p.sayfa)) === 0, 60_000, "personelin kuyruğu boşalmadı").catch(() => {});
    denetle((await personelinSatiri()) === beklenenSatir, `personelin her okutması bir kez yazıldı (${await personelinSatiri()} / ${beklenenSatir})`);
    const bolunen = Number((await sql<{ n: string }[]>`SELECT count(*) AS n FROM magaza_stok_okutmalari WHERE kisi_id = ${personel.id} AND urun_id IS NULL`)[0].n);
    denetle(bolunen === 0, `okuyucunun hiçbir kodu bölünmedi (katalogda olmayan okutma ${bolunen})`);
    await duzen(p.sayfa, "Sayım ekranı 320 px");
    await ekran(p.sayfa, "sayim-ekrani-320");

    // 3. İki telefon aynı ürünü sayar
    console.log("3. İki telefon aynı ürünü sayar");
    await okut(m.sayfa, ortakBarkod);
    await okut(m.sayfa, ortakBarkod);
    const ortakId = (await sql<{ id: number }[]>`SELECT id FROM perakende_urunler WHERE branch_id = ${SUBE} AND barkod = ${ortakBarkod}`)[0].id;
    const toplamOf = async () =>
      Number((await sql<{ t: string }[]>`SELECT coalesce(sum(adet), 0) AS t FROM magaza_stok_okutmalari WHERE belge_id = ${belge} AND urun_id = ${ortakId}`)[0].t);
    await bekle(async () => (await toplamOf()) >= 5 && (await bekleyen(m.sayfa)) === 0, 30_000, "müdürün kuyruğu boşalmadı").catch(() => {});
    denetle((await toplamOf()) === 5, `veritabanında ortak ürün 3 + 2 = 5 (${await toplamOf()})`);
    const uctan = await p.sayfa.evaluate(
      async ({ sube, belge, urun }) => {
        const r = await fetch(`/api/magaza/sayim/belge?sube=${sube}&belge=${belge}&cihaz=x`);
        const d = (await r.json()) as { urunler: { urunId: number; sayilan: number }[] };
        return d.urunler.find((x) => x.urunId === urun)?.sayilan ?? 0;
      },
      { sube: SUBE, belge, urun: ortakId },
    );
    denetle(uctan === 5, `uçtan (personelin telefonu) ortak ürün 5 (${uctan})`);

    // 4. Çevrimdışı, sunucu yeniden açılır (yeni sürüm), sayfa yenilenir: kuyruk tek gönderimle boşalır
    console.log("4. Çevrimdışı kuyruk ve yeni sürüm");
    const once = Number((await sql<{ n: string }[]>`SELECT count(*) AS n FROM magaza_stok_okutmalari WHERE belge_id = ${belge}`)[0].n);
    await p.baglam.setOffline(true);
    const cevrimdisi = [ortakBarkod, ortakBarkod, barkodOf(3_000), ean13("400000000001"), barkodOf(3_001)];
    for (const kod of cevrimdisi) await okut(p.sayfa, kod);
    await bekle(async () => (await bekleyen(p.sayfa)) === cevrimdisi.length, 10_000, "çevrimdışı okutmalar kuyrukta yok").catch(() => {});
    const bekleyenSayi = await bekleyen(p.sayfa);
    denetle(bekleyenSayi === cevrimdisi.length, `çevrimdışı ${cevrimdisi.length} okutma telefonda bekliyor (${bekleyenSayi})`);
    // Eski sayfa bağlantı gelse de gönderemesin: okutmalar yalnız telefonun deposunda yeni sürüme geçmeli
    const OLAY_UCU = "**/api/magaza/sayim/olaylar";
    await p.sayfa.route(OLAY_UCU, (r) => void r.abort());
    await sunucuyuKapat(sunucu);
    await p.baglam.setOffline(false);
    sunucu = sunucuyuAc(env);
    await sunucuHazir();
    await p.sayfa.reload({ waitUntil: "domcontentloaded" });
    await p.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
    await bekle(async () => (await bekleyen(p.sayfa)) === cevrimdisi.length, 15_000, "yenilemeden sonra kuyruk telefonda yok").catch(() => {});
    denetle((await bekleyen(p.sayfa)) === cevrimdisi.length, `yeni sürümde sayfa yenilendi, ${cevrimdisi.length} okutma telefonda (${await bekleyen(p.sayfa)})`);
    const yazilanlar: number[] = [];
    p.sayfa.on("response", (r) => {
      if (r.request().method() === "POST" && r.url().includes("/api/magaza/sayim/olaylar")) yazilanlar.push(r.status());
    });
    await p.sayfa.unroute(OLAY_UCU);
    const satir = async () => Number((await sql<{ n: string }[]>`SELECT count(*) AS n FROM magaza_stok_okutmalari WHERE belge_id = ${belge}`)[0].n);
    await bekle(async () => (await satir()) - once >= cevrimdisi.length && (await bekleyen(p.sayfa)) === 0, 30_000, "yenilemeden sonra kuyruk boşalmadı").catch(() => {});
    const sonra = await satir();
    denetle(sonra - once === cevrimdisi.length, `yeni sürümden sonra her okutma bir kez yazıldı (${sonra - once} / ${cevrimdisi.length})`);
    denetle(yazilanlar.length === 1 && yazilanlar[0] === 200, `kuyruk tek gönderimle boşaldı (${yazilanlar.join(", ") || "yanıt yok"})`);
    denetle((await toplamOf()) === 7, `ortak ürün 7 (${await toplamOf()})`);
    const bilinmeyen = Number((await sql<{ n: string }[]>`SELECT count(*) AS n FROM magaza_stok_okutmalari WHERE belge_id = ${belge} AND urun_id IS NULL`)[0].n);
    denetle(bilinmeyen === 1, `bilinmeyen barkod ürünsüz yazıldı (${bilinmeyen})`);
    const tekrar = Number((await sql<{ n: string }[]>`SELECT count(*) - count(DISTINCT id) AS n FROM magaza_stok_okutmalari WHERE belge_id = ${belge}`)[0].n);
    denetle(tekrar === 0, "aynı kimlik iki kez yazılmadı");

    // 5. Düzen: bilgisayar
    console.log("5. Bilgisayar (1280 px)");
    const b = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, mudur, { viewport: { width: 1280, height: 900 }, locale: "en-GB" });
    await b.sayfa.goto(`${BASE}${SAYIM_YOLU}/${belge}`, { waitUntil: "networkidle" });
    await b.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
    await duzen(b.sayfa, "Sayım ekranı 1280 px", false);
    await ekran(b.sayfa, "sayim-ekrani-1280");
    await b.sayfa.goto(`${BASE}${SAYIM_YOLU}`, { waitUntil: "networkidle" });
    await duzen(b.sayfa, "Sayımlar 1280 px", false);
    await ekran(b.sayfa, "sayimlar-1280");
    await p.sayfa.goto(`${BASE}${SAYIM_YOLU}`, { waitUntil: "networkidle" });
    await duzen(p.sayfa, "Sayımlar 320 px");

    // 6. Kör sayım: kasanın stok özeti veritabanındayken sayfanın HTML'i, RSC yükü, uçlar ve sözlük o sayıları taşımaz
    console.log("6. Kör sayım: sayfa, RSC yükü, uçlar ve sözlük (personel ve müdür)");
    for (const [ad, x] of [
      ["personel", p],
      ["müdür", m],
    ] as const) {
      const yanitlar = await x.sayfa.evaluate(
        async ({ sube, belge, yol }) => {
          const istekler: [string, Record<string, string>][] = [
            [`${yol}/${belge}`, {}],
            [`${yol}/${belge}`, { RSC: "1" }],
            [yol, { RSC: "1" }],
            [`/api/magaza/sayim/belge?sube=${sube}&belge=${belge}&cihaz=x`, {}],
            [`/api/magaza/sayim/sozluk?sube=${sube}`, {}],
          ];
          return Promise.all(
            istekler.map(async ([u, h]) => {
              const r = await fetch(u, { headers: h, cache: "no-store" });
              return { u: `${u}${h.RSC ? " (RSC)" : ""}`, durum: r.status, tur: r.headers.get("content-type") ?? "", metin: await r.text() };
            }),
          );
        },
        { sube: SUBE, belge, yol: SAYIM_YOLU },
      );
      for (const y of yanitlar) {
        const sizan = KOR_SAYILAR.filter((n) => new RegExp(`(?<![0-9])${n}(?![0-9])`).test(y.metin));
        const anahtar = /"(beklenen|fark|bakiye|bakiyeler|stokOzeti)"\s*:/.test(y.metin);
        denetle(y.durum === 200 && y.metin.length > 0 && !sizan.length && !anahtar, `${ad} · ${y.u}: ${y.durum}, ${y.tur.split(";")[0]}, ${y.metin.length} bayt; stok özetinin sayısı ve beklenen yok${sizan.length ? ` (SIZAN: ${sizan.join(", ")})` : ""}`);
      }
    }

    // 7. İnceleme düzeltmeleri
    console.log("7. Yanıt kaybı, dize biçimi, sözlük yenilenmesi, telefonda kalan kuyruklar, sekme başlığı");
    await p.sayfa.goto(`${BASE}${SAYIM_YOLU}/${belge}`, { waitUntil: "networkidle" });
    await p.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
    const baslik = await p.sayfa.title();
    // Başlığın sonu panelin adı (kökün şablonu, "· Asil yönetim paneli"); sayfanın kendi parçası şubenin dilinde
    const sayfaBasligi = baslik.split(" · ")[0];
    denetle(sayfaBasligi === `Count #${belge}`, `sekme başlığı şubenin dilinde (${baslik})`);
    const satirSayisi = async (b: number, kod: string) => Number((await sql<{ n: string }[]>`SELECT count(*) AS n FROM magaza_stok_okutmalari WHERE belge_id = ${b} AND barkod = ${kod}`)[0].n);
    const ekrandaki = async (kod: string) =>
      p.sayfa.evaluate(
        async ({ kod, sube, belge }) => {
          const satir = document.querySelector(`[data-okutma-satiri="${kod}"]`)?.textContent ?? "";
          const r = await fetch(`/api/magaza/sayim/belge?sube=${sube}&belge=${belge}&cihaz=x`, { cache: "no-store" });
          const d = (await r.json()) as { ozet: { urun: number; adet: number } };
          return {
            toplam: Number(/Total (\d+)/.exec(satir)?.[1] ?? -1),
            urun: Number(document.querySelector("[data-ilerleme-urun]")?.textContent?.replace(/\D/g, "") ?? -1),
            adet: Number(document.querySelector("[data-ilerleme-adet]")?.textContent?.replace(/\D/g, "") ?? -1),
            sunucu: d.ozet,
          };
        },
        { kod, sube: SUBE, belge },
      );

    // (a) Yanıt kaybı: üçüncü okutmanın gönderimi sunucuya yazılır ama yanıtı telefona ulaşmaz; telefon yeniden gönderir
    const kayip = barkodOf(200);
    await okut(p.sayfa, kayip);
    await okut(p.sayfa, kayip);
    await bekle(async () => (await bekleyen(p.sayfa)) === 0 && (await satirSayisi(belge, kayip)) === 2, 15_000, "ilk iki okutma gitmedi").catch(() => {});
    let dusuruldu = false;
    await p.sayfa.route(OLAY_UCU, (r) => {
      if (dusuruldu) return void r.continue();
      dusuruldu = true;
      void r.fetch().then(() => r.abort());
    });
    await okut(p.sayfa, kayip);
    await bekle(async () => dusuruldu && (await bekleyen(p.sayfa)) === 0 && (await satirSayisi(belge, kayip)) === 3, 20_000, "yeniden gönderim olmadı").catch(() => {});
    await p.sayfa.unroute(OLAY_UCU);
    await bekle(async () => (await ekrandaki(kayip)).toplam === 3, 5_000, "ekrandaki toplam").catch(() => {});
    const e = await ekrandaki(kayip);
    denetle(dusuruldu && (await satirSayisi(belge, kayip)) === 3, `yanıtı kaybolan okutma bir kez yazıldı (${await satirSayisi(belge, kayip)} / 3)`);
    denetle(e.toplam === 3, `yeniden gönderimden ("yinelenen") sonra ekrandaki toplam 3 (${e.toplam})`);
    denetle(e.urun === e.sunucu.urun && e.adet === e.sunucu.adet, `ilerleme sunucuyla aynı (ekran ${e.urun} / ${e.adet}, sunucu ${e.sunucu.urun} / ${e.sunucu.adet})`);

    // (b) DataWedge'in dize biçimi: Bölüm kutusu ve adet kutusu odaktayken gelen kod okutmadır, kutuya yazılmaz
    const bolumKutusu = "[data-sayim-ekrani] input[data-bolum]";
    await p.sayfa.fill(bolumKutusu, "Shelf 3");
    await p.sayfa.focus(bolumKutusu);
    const dize = barkodOf(201);
    const onceCizim = await p.sayfa.evaluate(() => window.__sayimCizim?.length ?? 0);
    await p.sayfa.keyboard.insertText(dize);
    await p.sayfa.keyboard.press("Enter");
    await p.sayfa.waitForFunction((n) => (window.__sayimCizim?.length ?? 0) > n, onceCizim, { timeout: 10_000 }).catch(() => {});
    await bekle(async () => (await satirSayisi(belge, dize)) === 1, 10_000, "dize biçimindeki okutma yazılmadı").catch(() => {});
    const bolumDegeri = await p.sayfa.evaluate((s) => (document.querySelector(s) as HTMLInputElement).value, bolumKutusu);
    const yazilanBolum = (await sql<{ bolum: string | null }[]>`SELECT bolum FROM magaza_stok_okutmalari WHERE belge_id = ${belge} AND barkod = ${dize}`)[0]?.bolum ?? null;
    denetle((await satirSayisi(belge, dize)) === 1 && bolumDegeri === "Shelf 3" && yazilanBolum === "Shelf 3", `Bölüm odaktayken dize biçimi okutma sayıldı, bölüm bozulmadı ("${bolumDegeri}", yazılan "${yazilanBolum}")`);
    await p.sayfa.getByRole("button", { name: "Change quantity" }).first().click();
    await p.sayfa.waitForSelector("[data-sayim-ekrani] form input[inputmode='numeric']");
    const adetOnce = await p.sayfa.evaluate(() => (document.querySelector("[data-sayim-ekrani] form input[inputmode='numeric']") as HTMLInputElement).value);
    await p.sayfa.focus("[data-sayim-ekrani] form input[inputmode='numeric']");
    const dize2 = barkodOf(202);
    await p.sayfa.keyboard.insertText(dize2);
    await p.sayfa.keyboard.press("Enter");
    await bekle(async () => (await satirSayisi(belge, dize2)) === 1, 10_000, "adet kutusundaki okutma yazılmadı").catch(() => {});
    const adetSonra = await p.sayfa.evaluate(() => (document.querySelector("[data-sayim-ekrani] form input[inputmode='numeric']") as HTMLInputElement | null)?.value ?? null);
    denetle((await satirSayisi(belge, dize2)) === 1 && adetSonra === adetOnce, `adet kutusu odaktayken dize biçimi okutma sayıldı, adet değişmedi (${adetOnce} → ${adetSonra})`);
    await p.sayfa.getByRole("button", { name: "Cancel" }).first().click();
    await p.sayfa.fill(bolumKutusu, "");

    // (c) Sayım sürerken katalogda karşılığı oluşan barkod: sözlük yenilenir, satır ve sayılanlar adıyla
    const yeniKod = ean13("400000000777");
    await okut(p.sayfa, yeniKod);
    // Ekrandaki sayaç kuyruğa yazılmadan önce de 0 gösterebilir (geçiş): ölçü veritabanı. İlk okutma ürün eklenmeden yazılmalı
    await bekle(async () => (await satirSayisi(belge, yeniKod)) === 1, 10_000, "bilinmeyen okutma gitmedi").catch(() => {});
    await sql`INSERT INTO perakende_urunler (branch_id, ad, barkod, kategori_yolu, satis_birimi, fiyat) VALUES (${SUBE}, 'New Arrival Throw', ${yeniKod}, 'Living > Cushions', 'adet', 50000)`;
    await okut(p.sayfa, yeniKod);
    await okut(p.sayfa, yeniKod);
    await bekle(
      async () => p.sayfa.evaluate(() => [...document.querySelectorAll("[data-sayilanlar] li")].some((li) => /New Arrival Throw\s*2/.test(li.textContent ?? ""))),
      15_000,
      "yeni ürün sayılanlarda adıyla görünmedi",
    ).catch(() => {});
    const yeniSatir = await p.sayfa.evaluate((k) => document.querySelector(`[data-okutma-satiri="${k}"]`)?.textContent ?? "", yeniKod);
    await bekle(async () => (await satirSayisi(belge, yeniKod)) === 3 && (await bekleyen(p.sayfa)) === 0, 10_000, "yeni ürünün okutmaları gitmedi").catch(() => {});
    const sayilanAd = await p.sayfa.evaluate(() => [...document.querySelectorAll("[data-sayilanlar] li")].map((li) => li.textContent ?? "").filter((t) => /New Arrival|#\d/.test(t)));
    denetle(/New Arrival Throw/.test(yeniSatir) && !/Unknown/.test(yeniSatir) && /Total 2/.test(yeniSatir), `katalogda karşılığı oluşan barkod adıyla görünür ("${yeniSatir.slice(0, 60)}")`);
    denetle(sayilanAd.length === 1 && /New Arrival Throw\s*2/.test(sayilanAd[0]), `sayılanlarda adsız "#kimlik" satırı yok (${JSON.stringify(sayilanAd)})`);

    // (d) Kapanan sayımın telefonda kalan okutmaları: çevrimdışı okutulur, sekme kapanır, sayım iptal edilir, yenisi açılır
    await p.baglam.setOffline(true);
    const kalan = [barkodOf(300), barkodOf(301), barkodOf(302), barkodOf(303)];
    for (const kod of kalan) await okut(p.sayfa, kod);
    await bekle(async () => (await bekleyen(p.sayfa)) === kalan.length, 10_000, "çevrimdışı okutmalar kuyrukta yok").catch(() => {});
    await p.sayfa.close();
    await sql`UPDATE magaza_stok_belgeleri SET durum = 'iptal' WHERE id = ${belge}`;
    await m.sayfa.goto(`${BASE}${SAYIM_YOLU}`, { waitUntil: "networkidle" });
    await m.sayfa.getByRole("link", { name: "Start a count" }).first().click();
    await m.sayfa.waitForURL(/\/panel\/magaza\/sayim\/yeni$/);
    await m.sayfa.click("[data-kapsam-secenegi='tam'] input");
    await m.sayfa.getByRole("button", { name: "Start count" }).click();
    await m.sayfa.waitForURL(/\/panel\/magaza\/sayim\/\d+$/, { timeout: 20_000 });
    const belge2 = Number(/(\d+)$/.exec(m.sayfa.url())![1]);
    await p.baglam.setOffline(false);
    const p2 = await p.baglam.newPage();
    p2.on("pageerror", (x) => hatalar.push(`sayfa hatası (personel): ${x.message}`));
    await p2.goto(`${BASE}${SAYIM_YOLU}`, { waitUntil: "networkidle" });
    await p2.waitForSelector(`[data-telefondaki-kuyruk="${belge}"][data-reddedilen="${kalan.length}"]`, { timeout: 20_000 }).catch(() => {});
    const gosterge = await p2.evaluate((b) => {
      const li = document.querySelector(`[data-telefondaki-kuyruk="${b}"]`);
      return li ? { bekleyen: li.getAttribute("data-bekleyen"), reddedilen: li.getAttribute("data-reddedilen"), metin: li.textContent ?? "" } : null;
    }, belge);
    const kapaliSatir = Number((await sql<{ n: string }[]>`SELECT count(*) AS n FROM magaza_stok_okutmalari WHERE belge_id = ${belge} AND barkod IN ${sql(kalan)}`)[0].n);
    denetle(
      !!gosterge && gosterge.bekleyen === "0" && gosterge.reddedilen === String(kalan.length) && kapaliSatir === 0,
      `kapanan sayımın ${kalan.length} okutması Sayımlar'da "yazılamadı" diye görünür, yazılmadı (${gosterge?.metin ?? "gösterge yok"}; veritabanında ${kapaliSatir})`,
    );
    await duzen(p2, "Sayımlar 320 px (telefonda bekleyen göstergesiyle)");
    await ingilizce(p2, "Sayımlar (gösterge)");
    await ekran(p2, "sayimlar-bekleyen-320");
    denetle((await p2.title()).split(" · ")[0] === "Stock count", `Sayımlar'ın sekme başlığı İngilizce (${await p2.title()})`);

    // (e) Başka hesabın okutmaları: personel çevrimdışı okutur, telefonda müdür girer
    await p2.goto(`${BASE}${SAYIM_YOLU}/${belge2}`, { waitUntil: "networkidle" });
    await p2.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
    await p.baglam.setOffline(true);
    const baskasi = [barkodOf(400), barkodOf(401), barkodOf(402)];
    for (const kod of baskasi) await okut(p2, kod);
    await bekle(async () => (await bekleyen(p2)) === baskasi.length, 10_000, "personelin çevrimdışı okutmaları kuyrukta yok").catch(() => {});
    const guvenli = session.SESSION_COOKIE.startsWith("__Host-");
    const cerezUrl = guvenli ? BASE.replace(/^http:/, "https:") : BASE;
    await p.baglam.addCookies([{ name: session.SESSION_COOKIE, value: await imzala(mudur), url: cerezUrl, httpOnly: true, secure: guvenli, sameSite: "Lax" }]);
    await p.baglam.setOffline(false);
    await p2.goto(`${BASE}${SAYIM_YOLU}/${belge2}`, { waitUntil: "networkidle" });
    await p2.waitForSelector(`[data-baska-hesap="${baskasi.length}"]`, { timeout: 15_000 }).catch(() => {});
    const baskaGorunur = await p2.evaluate(() => document.querySelector("[data-baska-hesap]")?.getAttribute("data-baska-hesap") ?? null);
    const mudurAdina = Number((await sql<{ n: string }[]>`SELECT count(*) AS n FROM magaza_stok_okutmalari WHERE belge_id = ${belge2} AND barkod IN ${sql(baskasi)}`)[0].n);
    denetle(baskaGorunur === String(baskasi.length) && mudurAdina === 0, `müdürün ekranında personelin ${baskasi.length} okutması bekliyor görünür, kimsenin adına yazılmadı (${baskaGorunur}; ${mudurAdina})`);
    await p.baglam.addCookies([{ name: session.SESSION_COOKIE, value: await imzala(personel), url: cerezUrl, httpOnly: true, secure: guvenli, sameSite: "Lax" }]);
    await p2.goto(`${BASE}${SAYIM_YOLU}/${belge2}`, { waitUntil: "networkidle" });
    const personelAdina = async () => Number((await sql<{ n: string }[]>`SELECT count(*) AS n FROM magaza_stok_okutmalari WHERE belge_id = ${belge2} AND kisi_id = ${personel.id} AND barkod IN ${sql(baskasi)}`)[0].n);
    await bekle(async () => (await personelAdina()) === baskasi.length, 20_000, "personel girince okutmaları gitmedi").catch(() => {});
    denetle((await personelAdina()) === baskasi.length, `personel yeniden girince ${baskasi.length} okutma onun adıyla yazıldı (${await personelAdina()})`);

    // (g) İki cihaz farklı ürün sayar, sayfa yenilenmez: personelin ilerlemesi müdürün saydıklarını da içerir (sunucunun özeti)
    await bekle(async () => (await bekleyen(p2)) === 0, 10_000, "personelin kuyruğu boşalmadı").catch(() => {});
    await m.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
    const mudurunKodlari = [barkodOf(500), barkodOf(501), barkodOf(501)];
    for (const kod of mudurunKodlari) await okut(m.sayfa, kod);
    const belge2Satiri = async () => Number((await sql<{ n: string }[]>`SELECT count(*) AS n FROM magaza_stok_okutmalari WHERE belge_id = ${belge2}`)[0].n);
    const mudurOnce = baskasi.length + mudurunKodlari.length;
    await bekle(async () => (await belge2Satiri()) === mudurOnce && (await bekleyen(m.sayfa)) === 0, 15_000, "müdürün okutmaları gitmedi").catch(() => {});
    for (const kod of [barkodOf(510), barkodOf(511)]) await okut(p2, kod);
    await bekle(async () => (await belge2Satiri()) === mudurOnce + 2 && (await bekleyen(p2)) === 0, 15_000, "personelin okutmaları gitmedi").catch(() => {});
    const ikiCihaz = async () =>
      p2.evaluate(
        async ({ sube, belge }) => {
          const r = await fetch(`/api/magaza/sayim/belge?sube=${sube}&belge=${belge}&cihaz=x`, { cache: "no-store" });
          const d = (await r.json()) as { ozet: { urun: number; adet: number } };
          return {
            urun: Number(document.querySelector("[data-ilerleme-urun]")?.textContent?.replace(/\D/g, "") ?? -1),
            adet: Number(document.querySelector("[data-ilerleme-adet]")?.textContent?.replace(/\D/g, "") ?? -1),
            sunucu: d.ozet,
          };
        },
        { sube: SUBE, belge: belge2 },
      );
    await bekle(async () => {
      const x = await ikiCihaz();
      return x.urun === x.sunucu.urun && x.adet === x.sunucu.adet;
    }, 5_000, "ilerleme").catch(() => {});
    const ic = await ikiCihaz();
    denetle(
      ic.urun === ic.sunucu.urun && ic.adet === ic.sunucu.adet && ic.sunucu.urun === 7 && ic.sunucu.adet === 8,
      `iki cihaz farklı ürün saydı, sayfa yenilenmedi: personelin ilerlemesi sunucuyla aynı (ekran ${ic.urun} / ${ic.adet}, sunucu ${ic.sunucu.urun} / ${ic.sunucu.adet}; beklenen 7 / 8)`,
    );
    await p2.close();

    for (const x of [m, p, b]) await x.baglam.close();
    console.log(`\nÖlçüm: ${JSON.stringify(olcum)}`);
  } finally {
    await tarayici.close();
    if (sunucu) await sunucuyuKapat(sunucu);
    await sql.end();
  }
  if (hatalar.length) {
    console.log(`\n${hatalar.length} denetim düştü:\n- ${hatalar.join("\n- ")}`);
    process.exit(1);
  }
  console.log("\nHepsi geçti.");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
