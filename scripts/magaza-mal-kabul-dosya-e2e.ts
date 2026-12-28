/**
 * Mal kabule dosyadan eklemenin gerçek tarayıcı denemesi (docs/MAGAZA-STOK.md › Mal kabule dosyadan ekleme). Panel kendi
 * portunda ve kendi veritabanında açılır; Chrome ya da Chromium (Playwright) ile mağaza müdürü:
 *
 * 1. Telefonda (390 px) mal kabul açar, "Add from file" ile dosya sayfasına geçer; şablon İngilizce.
 * 2. .xlsx çeki listesi: sayaçlar, bilinmeyen barkod ve stok kodu, küsuratlı adet ve yinelenen satır önizlemede; atla kutusu
 *    işaretlenmeden eklenmez; eklenince olaylar dosyanın kimliğiyle, adetler toplanmış.
 * 3. Bilgisayarda (1280 px) .csv çeki listesi: ikinci bilinmeyen barkod, küsuratlı adet, toplam satırı ve yinelenen satır.
 * 4. Okutma ekranı: "yeniden okutmayın" uyarısı ve Tamamla'yı durduran barkodlar; okutulan tek satır geri alınır, dosyanınkiler
 *    kalır.
 * 5. Aynı .xlsx yeniden seçilince uyarır, yazılacak satır yoktur.
 * 6. İki dosya da geri alınır, düzeltilmiş .xlsx eklenir, müdür mal kabulü tamamlar; adetler belgede doğru, kapanmış belgede
 *    dosya eklenmez.
 * 7. Düzen: iki genişlikte yatay taşma yok, dokunmatikte hedefler en az 44 px, İngilizce şubede Türkçe harf yok.
 *
 *   createdb lm_mk_dosya_e2e
 *   DATABASE_URL=postgres://localhost/lm_mk_dosya_e2e npx tsx scripts/predeploy.ts   # göçler ve başlangıç verisi (yerel)
 *   npx next build
 *   E2E_DATABASE_URL=postgres://localhost/lm_mk_dosya_e2e npx tsx scripts/magaza-mal-kabul-dosya-e2e.ts
 *
 * Seçenekler (ortam): E2E_PORT (3931), E2E_EKRAN (ekran görüntülerinin klasörü; verilmezse alınmaz), E2E_GELISTIRME=1 (derleme
 * yerine `next dev`), E2E_KANAL (ör. `chrome`: kurulu tarayıcı). Playwright panelin bağımlılığı değil: projede yoksa NODE_PATH'teki
 * kurulum kullanılır. Saf kurallar tests/magaza-sayim-dosya.test.ts, eylemler ve yazım tests/magaza-mal-kabul-db.test.ts.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import ExcelJS from "exceljs";
import postgres from "postgres";

import { yalnizBuAdres } from "../src/server/db/adres";
import { isLocalDbUrl } from "./test-db";

const root = process.cwd();
const yukle = createRequire(join(root, "package.json"));

const DB_URL = process.env.E2E_DATABASE_URL?.trim();
const PORT = Number(process.env.E2E_PORT ?? 3931);
const BASE = `http://localhost:${PORT}`;
const EKRAN = process.env.E2E_EKRAN?.trim() || null;
const GELISTIRME = process.env.E2E_GELISTIRME === "1";
const KANAL = process.env.E2E_KANAL?.trim() || undefined;
const SUBE = "e2e-mk-dosya";
const MK_YOLU = "/panel/magaza/mal-kabul";
const EPOSTA = "e2e-mk-dosya-mudur@ornek.test";
const XLSX_TURU = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

// ── Kullanılan kadarının tipi (Playwright panelin bağımlılığı değil) ─────────────────────────────────────────────

interface Konum {
  x: number;
  y: number;
  width: number;
  height: number;
}
interface Oge {
  boundingBox(): Promise<Konum | null>;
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
  getByRole(rol: string, o: Record<string, unknown>): { click(): Promise<void>; first(): { click(): Promise<void> } };
  fill(s: string, v: string): Promise<void>;
  keyboard: { type(t: string, o?: { delay?: number }): Promise<void>; press(k: string): Promise<void> };
  screenshot(o: Record<string, unknown>): Promise<unknown>;
  on(olay: "pageerror", f: (e: Error) => void): void;
  $$(s: string): Promise<Oge[]>;
  setInputFiles(s: string, f: { name: string; mimeType: string; buffer: Buffer }): Promise<void>;
  waitForEvent(olay: "download", o?: Record<string, unknown>): Promise<Indirme>;
  close(): Promise<void>;
}
interface Indirme {
  suggestedFilename(): string;
  path(): Promise<string | null>;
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
const skuOf = (i: number) => `HL-${String(i).padStart(4, "0")}`;

async function bekle(kosul: () => Promise<boolean>, ms: number, ad: string): Promise<void> {
  const son = Date.now() + ms;
  while (Date.now() < son) {
    if (await kosul().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Beklenen olmadı: ${ad}`);
}

interface Kisi {
  id: number;
  name: string;
  role: "manager" | "staff";
  sv: number;
}

/** Yeniden koşulabilir: önceki denemenin şubesi ve müdürü silinir; belgeye bağlı tablolar belgeden önce */
async function hazirla(sql: postgres.Sql): Promise<Kisi> {
  const belgeler = sql`SELECT id FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM magaza_stok_cihazlari WHERE belge_id IN (${belgeler})`;
  await sql`DELETE FROM magaza_stok_belge_satirlari WHERE belge_id IN (${belgeler})`;
  await sql`DELETE FROM magaza_stok_okutmalari WHERE belge_id IN (${belgeler})`;
  await sql`DELETE FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM magaza_stok_ozetleri WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM perakende_urunler WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM users WHERE email = ${EPOSTA}`;
  await sql`DELETE FROM branches WHERE id = ${SUBE}`;
  await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order, country, currency, business_type, sector, locale, features)
            VALUES (${SUBE}, 'Karen E2E', 'fiziksel', 'asilpos', true, 45, 'KE', 'KES', 'perakende', 'ev_yasam', 'en', ${sql.array(["barkod", "varyant", "stok", "malkabul", "sayim"])})`;
  const [r] = await sql<{ id: number; session_version: number }[]>`
    INSERT INTO users (name, email, role, branch_id, password_hash) VALUES ('Wanjiru', ${EPOSTA}, 'manager', ${SUBE}, 'x') RETURNING id, session_version`;
  const satirlar = Array.from({ length: 12 }, (_, i) => ({
    branch_id: SUBE,
    ad: `Product ${String(i + 1).padStart(2, "0")} ${["Beige", "Grey", "White", "Blue"][i % 4]}`,
    barkod: barkodOf(i + 1),
    sku: skuOf(i + 1),
    kategori_yolu: "Bedroom > Bed Linen",
    satis_birimi: "adet",
    fiyat: 100_00 + i,
  }));
  await sql`INSERT INTO perakende_urunler ${sql(satirlar)}`;
  return { id: r.id, name: "Wanjiru", role: "manager", sv: r.session_version };
}

const BASLIK = ["Barcode", "SKU", "Quantity"];

/** Çeki listesi: "Packing list" sayfası, başlık ve satırlar */
async function xlsx(satirlar: unknown[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Packing list");
  ws.addRow(BASLIK);
  for (const r of satirlar) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
const csv = (satirlar: unknown[][]) => Buffer.from([BASLIK, ...satirlar].map((r) => r.map((h) => (/[",]/.test(String(h ?? "")) ? `"${h}"` : (h ?? ""))).join(",")).join("\r\n") + "\r\n");

// ── Sunucu ─────────────────────────────────────────────────────────────────────────────────────────────────────

function sunucuyuAc(env: Record<string, string>): ChildProcess {
  const p = spawn(process.execPath, [join(root, "node_modules/next/dist/bin/next"), GELISTIRME ? "dev" : "start", "-p", String(PORT)], {
    cwd: root,
    env: { ...process.env, ...env, NODE_ENV: GELISTIRME ? "development" : "production", PORT: String(PORT) },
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
    180_000,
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

const TELEFON = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "en-GB", acceptDownloads: true };
const BILGISAYAR = { viewport: { width: 1280, height: 900 }, locale: "en-GB", acceptDownloads: true };

async function oturumlu(tarayici: Tarayici, imzala: (k: Kisi) => Promise<string>, cerez: string, k: Kisi, o: Record<string, unknown>): Promise<{ baglam: Baglam; sayfa: Sayfa }> {
  const baglam = await tarayici.newContext(o);
  // Derlenmiş sunucu çerezi `__Host-` önekiyle ve Secure ister; Chromium localhost'u güvenli sayar (magaza-sayim-e2e.ts)
  const guvenli = cerez.startsWith("__Host-");
  await baglam.addCookies([{ name: cerez, value: await imzala(k), url: guvenli ? BASE.replace(/^http:/, "https:") : BASE, httpOnly: true, secure: guvenli, sameSite: "Lax" }]);
  const sayfa = await baglam.newPage();
  sayfa.on("pageerror", (e) => hatalar.push(`sayfa hatası (${k.name}): ${e.message}`));
  return { baglam, sayfa };
}

/** Yatay taşma yok; ekranın (ya da açık pencerenin) görünür hedefleri en az 44 px (dokunmatikte) */
async function duzen(sayfa: Sayfa, ad: string, dokunmatik = true): Promise<void> {
  const d = await sayfa.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  denetle(d.sw <= d.cw, `${ad}: yatay taşma yok (${d.sw} / ${d.cw} px)`);
  if (!dokunmatik) return;
  const pencere = await sayfa.evaluate(() => !!document.querySelector("dialog[open]"));
  if (pencere) {
    await bekle(
      async () => {
        const once = await sayfa.evaluate(() => document.querySelector("dialog[open]")!.getBoundingClientRect().top);
        await new Promise((r) => setTimeout(r, 250));
        return once === (await sayfa.evaluate(() => document.querySelector("dialog[open]")!.getBoundingClientRect().top));
      },
      5_000,
      "pencere yerine oturmadı",
    );
  }
  const alan = pencere ? ["dialog[open]"] : ["[data-sayim-dosya]", "[data-sayim-ekrani]", "[data-fis-belgesi]", "[data-fis-ac-formu]", "[data-fis-eylemleri-ekran]"];
  const hedef = [
    ...alan.flatMap((a) => [`${a} button`, `${a} a`, `${a} input:not([type=hidden]):not([type=checkbox]):not([type=file])`, `${a} label:has(input[type=checkbox])`]),
    ...(pencere ? [] : ["main [lang] > a"]),
  ].join(", ");
  const kucuk: string[] = [];
  for (const o of await sayfa.$$(hedef)) {
    if (!(await o.isVisible())) continue;
    const k = await o.boundingBox();
    if (k && k.width > 0 && (k.height < 43.5 || k.width < 43.5)) kucuk.push(`${await o.evaluate((e) => e.getAttribute("aria-label") ?? e.textContent?.trim().slice(0, 20) ?? e.tagName)} ${Math.round(k.width)}x${Math.round(k.height)}`);
  }
  denetle(kucuk.length === 0, `${ad}: dokunmatik hedefler en az 44 px${kucuk.length ? ` (küçük: ${kucuk.join(", ")})` : ""}`);
}

async function ingilizce(sayfa: Sayfa, ad: string): Promise<void> {
  const metin = await sayfa.evaluate(() => [...document.querySelectorAll("main [lang='en'], dialog[open]")].map((x) => x.textContent ?? "").join(" "));
  const tr = metin.match(/[çğışöüÇĞİŞÖÜ]/g);
  denetle(metin.length > 20 && !tr, `${ad}: şubenin dilinde (İngilizce), Türkçe harf yok${tr ? ` (${tr.join("")})` : ""}`);
}

async function ekran(sayfa: Sayfa, ad: string): Promise<void> {
  if (!EKRAN) return;
  await sayfa.screenshot({ path: join(EKRAN, `${ad}.png`), fullPage: true });
}

const metinOf = (sayfa: Sayfa, s: string) => sayfa.evaluate((x) => document.querySelector(x)?.textContent ?? "", s);
const varMi = (sayfa: Sayfa, s: string) => sayfa.evaluate((x) => !!document.querySelector(x), s);
const sayacOf = (sayfa: Sayfa, ad: string) => sayfa.evaluate((x) => Number(document.querySelector(`[data-dosya-sayac='${x}']`)?.getAttribute("data-n") ?? -1), ad);
const kapaliMi = (sayfa: Sayfa, s: string) => sayfa.evaluate((x) => (document.querySelector(x) as HTMLButtonElement | null)?.disabled ?? null, s);

const nedenler = (sayfa: Sayfa, kod: string) =>
  sayfa.evaluate((x) => [...document.querySelectorAll("[data-dosya-satiri]")].filter((r) => r.querySelector(`[data-dosya-neden='${x}']`)).map((r) => r.textContent ?? ""), kod);

/** Dosyayı seçer (gizli girdi) ve önizlemeyi ya da dosya hatasını bekler */
async function dosyaSec(sayfa: Sayfa, ad: string, buffer: Buffer, mimeType: string): Promise<void> {
  await sayfa.waitForSelector("[data-dosya-input]", { state: "attached" });
  await sayfa.setInputFiles("[data-dosya-input]", { name: ad, mimeType, buffer });
  await sayfa.waitForSelector("[data-dosya-onizleme], [data-dosya-dosya-hatasi], [data-dosya-hata]", { timeout: 120_000 });
}

/** Sayfayı açar ve öğenin etkileşime hazır olmasını bekler (React bağlanmadan yapılan tıklama kaybolur) */
async function ac(sayfa: Sayfa, yol: string, oge: string): Promise<void> {
  await sayfa.goto(`${BASE}${yol}`, GELISTIRME ? { waitUntil: "load", timeout: 240_000 } : { waitUntil: "networkidle" });
  await sayfa.waitForSelector(oge, { timeout: 120_000 });
  await sayfa.waitForFunction((x) => Object.keys(document.querySelector(x) ?? {}).some((k) => k.startsWith("__reactProps")), oge, { timeout: 120_000 });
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
  let pw: { chromium: { launch(o?: { channel?: string }): Promise<Tarayici> } };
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
  Object.assign(process.env, { AUTH_SECRET, NODE_ENV: GELISTIRME ? "development" : "production" });
  const req = createRequire(join(root, "scripts/x.js"));
  const sOnly = req.resolve("server-only");
  req.cache[sOnly] = { id: sOnly, filename: sOnly, loaded: true, exports: {} } as unknown as NodeJS.Module;
  const session = (await import("../src/server/auth/session")) as typeof import("../src/server/auth/session");
  const imzala = (k: Kisi) => session.signSession({ sub: String(k.id), name: k.name, role: k.role, sv: k.sv });

  const sql = postgres(DB_URL, { max: 2, onnotice: () => {} });
  const env = { ...yalnizBuAdres(DB_URL), AUTH_SECRET, ADMIN_2FA_OPTIONAL: "1" };
  let sunucu: ChildProcess | null = null;
  const tarayici = await pw.chromium.launch({ channel: KANAL });
  try {
    console.log("Veri: şube, müdür ve 12 ürün");
    const mudur = await hazirla(sql);
    sunucu = sunucuyuAc(env);
    await sunucuHazir();
    console.log(`Sunucu ${BASE}${GELISTIRME ? " (next dev)" : ""}, tarayıcı ${tarayici.version()}`);
    /** Ürünü tanınmayan barkodlar: sağlaması tutar, katalogda yok */
    const YOK1 = ean13("400000000123");
    const YOK2 = ean13("400000000456");
    const adetler = async (belge: number) =>
      new Map(
        (await sql<{ kod: string; n: number }[]>`
          SELECT coalesce(u.barkod, o.barkod) AS kod, sum(o.adet)::int AS n FROM magaza_stok_okutmalari o LEFT JOIN perakende_urunler u ON u.id = o.urun_id
          WHERE o.belge_id = ${belge} GROUP BY 1`).map((x) => [x.kod, x.n]),
      );
    const kuyrukBos = (sayfa: Sayfa) => bekle(async () => (await sayfa.evaluate(() => document.querySelector("[data-kuyruk]")?.getAttribute("data-bekleyen"))) === "0", 20_000, "telefonun kuyruğu boşalmadı");
    const dosyayiGeriAl = async (sayfa: Sayfa, ad: string) => {
      await sayfa.click(`[data-dosya-geri-al][aria-label='Undo this file: ${ad}']`);
      await sayfa.waitForSelector("dialog[open] [data-dosya-geri-onay]");
      await ingilizce(sayfa, `Geri alma penceresi (${ad})`);
      await duzen(sayfa, `Geri alma penceresi (${ad})`, sayfa === t.sayfa);
      await sayfa.click("[data-dosya-geri-onay]");
      await sayfa.waitForSelector("[data-dosya-duyuru]", { timeout: 60_000 });
    };

    // 1. Müdür telefonda mal kabul açar, dosya sayfasına geçer
    console.log("1. Mal kabul ve dosya sayfası (müdür, 390 px)");
    const t = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, mudur, TELEFON);
    await ac(t.sayfa, `${MK_YOLU}/yeni`, "[data-fis-ac-formu]");
    await t.sayfa.click("[data-fis-ac-formu] input[value='tedarikci']");
    await t.sayfa.fill("[data-belge-no]", "PL-0042");
    await t.sayfa.fill("[data-tedarikci]", "Acme Textiles");
    await t.sayfa.click("[data-fis-ac]");
    await t.sayfa.waitForURL(/\/panel\/magaza\/mal-kabul\/\d+$/, { timeout: 120_000 });
    const mk = Number(/(\d+)$/.exec(t.sayfa.url())![1]);
    await t.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 120_000 });
    denetle((await metinOf(t.sayfa, "[data-mal-kabul-dosya-baglantisi]")).trim() === "Add from file", `okutma ekranında "Add from file" (#${mk})`);
    denetle(!(await varMi(t.sayfa, "[data-mal-kabul-dosya-uyarisi]")), "dosyasız belgede \"yeniden okutmayın\" uyarısı yok");
    await duzen(t.sayfa, "Okutma ekranı 390 px");
    await t.sayfa.click("[data-mal-kabul-dosya-baglantisi]");
    await t.sayfa.waitForURL(/\/dosya$/, { timeout: 120_000 });
    await t.sayfa.waitForSelector("[data-sayim-dosya='mal_kabul'][data-acik='1']");
    await ingilizce(t.sayfa, "Dosya sayfası");
    await duzen(t.sayfa, "Dosya sayfası 390 px");
    await ekran(t.sayfa, "dosya-sayfasi-390");
    const [indirme] = await Promise.all([t.sayfa.waitForEvent("download", { timeout: 30_000 }), t.sayfa.click("[data-dosya-sablon]")]);
    const sablonYolu = await indirme.path();
    const sablon = sablonYolu ? readFileSync(sablonYolu, "utf8") : "";
    denetle(sablon.replace(/^\uFEFF/, "") === "Barcode,SKU,Quantity\r\n", `şablon başlıkları (${indirme.suggestedFilename()}, ${JSON.stringify(sablon.slice(0, 60))})`);

    // 2. .xlsx: iki kez geçen satır, bilinmeyen barkod ve stok kodu, küsuratlı adet, stok koduyla satır
    console.log("2. Excel çeki listesi (390 px)");
    const excel = await xlsx([
      [barkodOf(1), null, 10],
      [barkodOf(2), null, 4],
      [barkodOf(1), null, 10],
      [YOK1, null, 3],
      [null, "HL-9999", 2],
      [barkodOf(3), null, 2.5],
      [null, skuOf(4), 5],
    ]);
    await dosyaSec(t.sayfa, "packing-list.xlsx", excel, XLSX_TURU);
    denetle((await sayacOf(t.sayfa, "hata")) === 2 && (await sayacOf(t.sayfa, "adet")) === 32, `sayaçlar: 2 sorunlu, 32 adet (${await sayacOf(t.sayfa, "hata")}, ${await sayacOf(t.sayfa, "adet")})`);
    const kesirli = await nedenler(t.sayfa, "adet_kesirli");
    denetle(kesirli.length === 1 && kesirli[0].includes(barkodOf(3)), `küsuratlı adet nedeniyle listelenir ("${kesirli[0]?.slice(0, 120)}")`);
    const sku = await nedenler(t.sayfa, "bilinmeyen_sku");
    denetle(sku.length === 1 && sku[0].includes("HL-9999"), `bilinmeyen stok kodu listelenir ("${sku[0]?.slice(0, 120)}")`);
    const bekleyen = await nedenler(t.sayfa, "bekleyen_barkod");
    denetle(bekleyen.length === 1 && bekleyen[0].includes(YOK1) && (await varMi(t.sayfa, "[data-dosya-bekleyen='1']")), `bilinmeyen barkod listelenir ("${bekleyen[0]?.slice(0, 120)}")`);
    denetle(/on more than one row|more than one row/i.test(await metinOf(t.sayfa, "[data-dosya-onizleme]")), "yinelenen satırın adedi toplanacağı söylenir");
    denetle((await adetler(mk)).size === 0, "önizleme hiçbir şey yazmaz");
    denetle((await kapaliMi(t.sayfa, "[data-dosya-yukle]")) === true, "atla kutusu işaretlenmeden ekleme kapalı");
    await ingilizce(t.sayfa, "Önizleme");
    await duzen(t.sayfa, "Önizleme 390 px");
    await ekran(t.sayfa, "onizleme-390");
    await t.sayfa.click("[data-dosya-atla] input[type=checkbox]");
    await t.sayfa.click("[data-dosya-yukle]");
    await t.sayfa.waitForSelector("[data-dosya-sonuc], [data-dosya-hata]", { timeout: 120_000 });
    denetle((await t.sayfa.evaluate(() => document.querySelector("[data-dosya-sonuc]")?.getAttribute("data-yazilan"))) === "5" && (await varMi(t.sayfa, "[data-dosya-sonuc-bekleyen='1']")), `sonuç: 5 satır, 1 bekleyen ("${(await metinOf(t.sayfa, "[data-dosya-sonuc]")).slice(0, 160)}")`);
    await ingilizce(t.sayfa, "Sonuç");
    await duzen(t.sayfa, "Sonuç 390 px");
    await ekran(t.sayfa, "sonuc-390");
    const a1 = await adetler(mk);
    denetle(a1.get(barkodOf(1)) === 20 && a1.get(barkodOf(2)) === 4 && a1.get(barkodOf(4)) === 5 && a1.get(YOK1) === 3 && !a1.has(barkodOf(3)), `belgedeki adetler (${JSON.stringify([...a1])})`);

    // 3. .csv, bilgisayarda
    console.log("3. CSV çeki listesi (1280 px)");
    const b = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, mudur, BILGISAYAR);
    await ac(b.sayfa, `${MK_YOLU}/${mk}/dosya`, "[data-dosya-input]");
    const virgullu = csv([
      [barkodOf(5), "", 6],
      [barkodOf(5), "", 6],
      [YOK2, "", 1],
      [barkodOf(6), "", "1,5"],
      ["Total", "", 19],
    ]);
    await dosyaSec(b.sayfa, "packing-list-2.csv", virgullu, "text/csv");
    denetle((await sayacOf(b.sayfa, "hata")) === 2 && (await sayacOf(b.sayfa, "adet")) === 13, `sayaçlar: 2 sorunlu, 13 adet (${await sayacOf(b.sayfa, "hata")}, ${await sayacOf(b.sayfa, "adet")})`);
    denetle((await nedenler(b.sayfa, "adet_kesirli")).length === 1 && (await nedenler(b.sayfa, "barkod_degil")).length === 1 && (await nedenler(b.sayfa, "bekleyen_barkod")).length === 1, "küsuratlı adet, toplam satırı ve bilinmeyen barkod nedenleriyle");
    await duzen(b.sayfa, "Önizleme 1280 px", false);
    await ekran(b.sayfa, "onizleme-1280");
    await b.sayfa.click("[data-dosya-atla] input[type=checkbox]");
    await b.sayfa.click("[data-dosya-yukle]");
    await b.sayfa.waitForSelector("[data-dosya-sonuc], [data-dosya-hata]", { timeout: 120_000 });
    const a2 = await adetler(mk);
    denetle(a2.get(barkodOf(5)) === 12 && a2.get(YOK2) === 1 && !a2.has(barkodOf(6)) && a2.get(barkodOf(1)) === 20, `CSV eklendi, öbür dosya değişmedi (${JSON.stringify([...a2])})`);
    await bekle(async () => (await b.sayfa.evaluate(() => document.querySelectorAll("[data-dosya-listesi-satiri='yuklendi']").length)) === 2, 10_000, "iki dosya listede").catch(() => {});
    denetle((await b.sayfa.evaluate(() => document.querySelectorAll("[data-dosya-listesi-satiri='yuklendi']").length)) === 2, "eklenmiş iki dosya listede");
    await duzen(b.sayfa, "Sonuç 1280 px", false);
    await ekran(b.sayfa, "sonuc-1280");

    // 4. Okutma ekranı: uyarı, engel, tek satırın geri alınması
    console.log("4. Tek satırın geri alınması (390 px)");
    await ac(t.sayfa, `${MK_YOLU}/${mk}`, "[data-sayim-ekrani][data-sozluk='hazir']");
    await t.sayfa.waitForSelector("[data-mal-kabul-dosya-uyarisi]", { timeout: 20_000 }).catch(() => {});
    denetle(await varMi(t.sayfa, "[data-mal-kabul-dosya-uyarisi]"), `dosyalı belgede uyarı ("${(await metinOf(t.sayfa, "[data-mal-kabul-dosya-uyarisi]")).slice(0, 140)}")`);
    denetle(await varMi(t.sayfa, "[data-fis-engelleri]"), "ürünü olmayan barkodlar Tamamla'yı durdurur");
    await ingilizce(t.sayfa, "Okutma ekranı");
    await duzen(t.sayfa, "Okutma ekranı (dosyalı) 390 px");
    await ekran(t.sayfa, "okutma-ekrani-390");
    await t.sayfa.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await t.sayfa.keyboard.type(barkodOf(2), { delay: 5 });
    await t.sayfa.keyboard.press("Enter");
    await bekle(async () => (await adetler(mk)).get(barkodOf(2)) === 5, 20_000, "telefonun okutması yazılmadı");
    denetle(true, "okutulan adet dosyanınkinin üstüne eklendi (5)");
    await t.sayfa.click(`[data-okutma-satiri='${barkodOf(2)}'] button:has-text('Undo')`);
    await bekle(async () => (await adetler(mk)).get(barkodOf(2)) === 4, 20_000, "satır geri alınmadı");
    await kuyrukBos(t.sayfa);
    const a3 = await adetler(mk);
    denetle(a3.get(barkodOf(2)) === 4 && a3.get(barkodOf(1)) === 20 && a3.get(barkodOf(5)) === 12, `yalnız o satır geri alındı (${JSON.stringify([...a3])})`);

    // 5. Aynı dosya yeniden
    console.log("5. Aynı dosya yeniden (390 ve 1280 px)");
    for (const [ad, x] of [["390 px", t], ["1280 px", b]] as const) {
      await ac(x.sayfa, `${MK_YOLU}/${mk}/dosya`, "[data-dosya-input]");
      await dosyaSec(x.sayfa, "packing-list.xlsx", excel, XLSX_TURU);
      denetle(await varMi(x.sayfa, "[data-dosya-uyarisi='dosya_onceden']"), `${ad}: aynı dosya uyarısı ("${(await metinOf(x.sayfa, "[data-dosya-uyarisi='dosya_onceden']")).slice(0, 140)}")`);
      denetle((await varMi(x.sayfa, "[data-dosya-yuklenecek-yok]")) && (await kapaliMi(x.sayfa, "[data-dosya-yukle]")) === true, `${ad}: yazılacak satır yok, düğme kapalı ("${await metinOf(x.sayfa, "[data-dosya-yukle]")}")`);
      await ingilizce(x.sayfa, `Aynı dosya ${ad}`);
      await duzen(x.sayfa, `Aynı dosya ${ad}`, x === t);
      await ekran(x.sayfa, `ayni-dosya-${ad.replace(" px", "")}`);
    }

    // 6. İki dosya geri alınır, düzeltilmişi eklenir, mal kabul tamamlanır
    console.log("6. Dosyaları geri al, düzelt, tamamla");
    await dosyayiGeriAl(b.sayfa, "packing-list-2.csv");
    const a4 = await adetler(mk);
    denetle(a4.get(barkodOf(5)) === 0 && a4.get(YOK2) === 0 && a4.get(barkodOf(1)) === 20, `CSV'nin satırları geri alındı, Excel'inkiler duruyor (${JSON.stringify([...a4])})`);
    await dosyayiGeriAl(t.sayfa, "packing-list.xlsx");
    denetle([...(await adetler(mk)).values()].every((n) => n === 0), "belgede adet kalmadı");
    await ac(t.sayfa, `${MK_YOLU}/${mk}/dosya`, "[data-dosya-input]");
    await dosyaSec(t.sayfa, "packing-list-corrected.xlsx", await xlsx([[barkodOf(1), null, 20], [barkodOf(2), null, 4], [barkodOf(3), null, 2], [null, skuOf(4), 5]]), XLSX_TURU);
    denetle((await sayacOf(t.sayfa, "hata")) === 0 && !(await varMi(t.sayfa, "[data-dosya-atla]")) && !(await varMi(t.sayfa, "[data-dosya-uyarisi]")), "düzeltilmiş dosya sorunsuz ve uyarısız");
    await t.sayfa.click("[data-dosya-yukle]");
    await t.sayfa.waitForSelector("[data-dosya-sonuc]", { timeout: 60_000 });
    await ac(t.sayfa, `${MK_YOLU}/${mk}`, "[data-sayim-ekrani][data-sozluk='hazir']");
    denetle(!(await varMi(t.sayfa, "[data-fis-engelleri]")), "Tamamla'yı durduran barkod yok");
    await t.sayfa.click("[data-fis-eylemleri-ekran] [data-fis-tamamla]");
    await t.sayfa.waitForSelector("[data-tamamla-ozeti]", { timeout: 30_000 });
    denetle(/4 products, 31 units in total/.test(await metinOf(t.sayfa, "[data-tamamla-ozeti]")), `pencerenin özeti ("${await metinOf(t.sayfa, "[data-tamamla-ozeti]")}")`);
    await ingilizce(t.sayfa, "Tamamla penceresi");
    await duzen(t.sayfa, "Tamamla penceresi 390 px");
    await ekran(t.sayfa, "tamamla-390");
    if (await varMi(t.sayfa, "[data-gec-kalan-onay]")) await t.sayfa.click("[data-gec-kalan-onay]");
    await t.sayfa.click("[data-tamamla-onay]");
    await bekle(async () => (await sql<{ durum: string }[]>`SELECT durum FROM magaza_stok_belgeleri WHERE id = ${mk}`)[0]?.durum === "onaylandi", 30_000, "mal kabul tamamlanmadı");
    denetle(true, "mal kabul tamamlandı");
    const satirlar = new Map((await sql<{ kod: string; n: number }[]>`
      SELECT u.barkod AS kod, s.sayilan::int AS n FROM magaza_stok_belge_satirlari s JOIN perakende_urunler u ON u.id = s.urun_id WHERE s.belge_id = ${mk} AND s.sayilan <> 0`).map((x) => [x.kod, x.n]));
    denetle(satirlar.size === 4 && satirlar.get(barkodOf(1)) === 20 && satirlar.get(barkodOf(2)) === 4 && satirlar.get(barkodOf(3)) === 2 && satirlar.get(barkodOf(4)) === 5, `belgenin satırları (${JSON.stringify([...satirlar])})`);
    await ac(b.sayfa, `${MK_YOLU}/${mk}/dosya`, "[data-sayim-dosya='mal_kabul']");
    denetle((await varMi(b.sayfa, "[data-sayim-dosya][data-acik='0']")) && !(await varMi(b.sayfa, "[data-dosya-input]")) && !(await varMi(b.sayfa, "[data-dosya-geri-al]")), "kapanmış belgede dosya eklenmez ve geri alınmaz, liste okunur");
    await duzen(b.sayfa, "Kapanmış belgenin dosyaları 1280 px", false);
    await ekran(b.sayfa, "kapanmis-1280");
  } finally {
    await tarayici.close().catch(() => {});
    if (sunucu) await sunucuyuKapat(sunucu);
    await sql.end();
  }
  if (hatalar.length) {
    console.error(`\n${hatalar.length} hata:\n${hatalar.map((h) => `  - ${h}`).join("\n")}`);
    process.exit(1);
  }
  console.log("\nHepsi geçti.");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
