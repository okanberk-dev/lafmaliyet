/**
 * Dosyadan açılış sayımının gerçek tarayıcı denemesi (KP-48c; docs/MAGAZA-STOK.md › Dosyadan açılış sayımı). Panelin derlenmiş
 * hali (`next build`) kendi portunda ve kendi veritabanında açılır; Chromium (Playwright) müdür, personel ve Tuzla'nın
 * müdürüyle:
 *
 * 1. Müdür (320 px) "Start a count"tan açılış sayımı açar; sayım ekranında "Load counts from a file" görünür (44 px). Telefonla
 *    bir ürün okutur (dosya üstüne ekler uyarısı için).
 * 2. Personel (320 px) aynı sayımı açar: bağlantı yok; dosya sayfasını adresle açamaz (kendi ana ekranına döner). Tuzla (kafe)
 *    dosya sayfasında tek cümle görür.
 * 3. Müdür bağlantıyla dosya sayfasına geçer; "Download template" başlıklı CSV indirir (İngilizce, BOM'lu).
 * 4. 3.500 satırlık XLSX (320 px): önizleme süresi; sayaçlar (3 sorunlu, 2 uyarılı); önce sorunlu satırlar, bilinmeyen barkod
 *    "Unknown barcode: not in this shop's catalogue" nedeniyle listelenir; ilk 200 satır, "Show more" ile 400; yükleme düğmesi
 *    atla kutusu işaretlenmeden kapalı. Kutu işaretlenir, düğmeye çift tıklanır: tek yükleme (hata kutusu yok), sonuç görünür
 *    alanda ve odakta; veritabanında 3.496 olay, anları dosyadaki an (belgenin açılışından önce: alt sınır yok), cihaz
 *    `dosya:`. "Back to the count" sayım ekranına döner: ilerleme dosyanın ürünlerini sayar.
 * 5. Aynı dosya yeniden: "already loaded", yazılacak yok, düğme kapalı.
 * 6. "Undo this file": onay penceresi (320 px'te 44 px), geri alınır; dosyanın toplamı 0, listede "Undone".
 * 7. Hatalı 20 satırlık XLSX 320, 1280 ve 768 px'te: nedenler görünür, düzen ve ekran görüntüsü. 768 px'te önizlemeden sonra
 *    katalog değişir: yükleme "The count or the file changed: preview again" der, hata görünür alanda, odak "Preview again"te;
 *    yeniden önizlenip atlanarak yüklenir.
 * 8. Ağ ve disk (320 px): önizlemeden sonra diskte değişen dosya yine yüklenir (baytlar seçilince belleğe alınır); yüklemeden
 *    sonra liste isteği düşerse sonuç yerinde ve odakta kalır, listede ikincil not ve "Refresh the list"; geri alma isteği
 *    düşerse pencere kapanır, "it may have been saved… (P-202)" görünür alanda ve odakta, hiçbir şey geri alınmaz; yeniden denenince geri alınır.
 *    Sonra sayım başka yerden kapanır: "Load" kapalı yanıtı alır, önizlemede dosya seçme düğmesi ve atla kutusu kalkar.
 * 9. Düzen: 320, 768 ve 1280 px'te yatay taşma yok; dokunmatikte hedefler en az 44 px; İngilizce şubede Türkçe harf yok.
 *
 *   createdb lm_kp48c_e2e
 *   DATABASE_URL=postgres://postgres@localhost:5432/lm_kp48c_e2e npx tsx scripts/predeploy.ts   # göçler ve başlangıç verisi (yerel)
 *   npx next build        # Turbopack (Tailwind yalnız onun yükleyicisinde; 44 px denetimi biçimli çizim ister)
 *   E2E_DATABASE_URL=postgres://postgres@localhost:5432/lm_kp48c_e2e npx tsx scripts/magaza-sayim-dosya-e2e.ts
 *
 * Seçenekler (ortam): E2E_PORT (3923), E2E_EKRAN (ekran görüntülerinin klasörü; verilmezse alınmaz). Playwright panelin
 * bağımlılığı değil: projede yoksa NODE_PATH'teki kurulum kullanılır. Saf kurallar tests/magaza-sayim-dosya.test.ts, veri
 * katmanı ve eylemler tests/magaza-sayim-dosya-db.test.ts.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

import ExcelJS from "exceljs";
import postgres from "postgres";

import { yalnizBuAdres } from "../src/server/db/adres";
import { isLocalDbUrl } from "./test-db";

const root = process.cwd();
const yukle = createRequire(join(root, "package.json"));

const DB_URL = process.env.E2E_DATABASE_URL?.trim();
const PORT = Number(process.env.E2E_PORT ?? 3923);
const BASE = `http://localhost:${PORT}`;
const EKRAN = process.env.E2E_EKRAN?.trim() || null;
const URUN_SAYISI = 3_500;
const SUBE = "e2e-dosya";
const SAYIM_YOLU = "/panel/magaza/sayim";
const EPOSTALAR = ["e2e-dosya-mudur@ornek.test", "e2e-dosya-personel@ornek.test", "e2e-dosya-tuzla@ornek.test"];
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
  keyboard: { type(t: string, o?: { delay?: number }): Promise<void>; press(k: string): Promise<void> };
  screenshot(o: Record<string, unknown>): Promise<unknown>;
  addInitScript(f: () => void): Promise<void>;
  on(olay: "pageerror", f: (e: Error) => void): void;
  $$(s: string): Promise<Oge[]>;
  /** Bellekteki dosya ya da diskteki dosyanın yolu (yol verilirse tarayıcının dosyası diske bağlıdır) */
  setInputFiles(s: string, f: { name: string; mimeType: string; buffer: Buffer } | string): Promise<void>;
  route(url: string, f: (rota: Rota, istek: Istek) => Promise<void>): Promise<void>;
  waitForEvent(olay: "download", o?: Record<string, unknown>): Promise<Indirme>;
  close(): Promise<void>;
}
interface Rota {
  abort(kod?: string): Promise<void>;
  continue(): Promise<void>;
}
interface Istek {
  method(): string;
  headers(): Record<string, string>;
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

declare global {
  interface Window {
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
const skuOf = (i: number) => `HL-${String(i).padStart(4, "0")}`;

async function bekle(kosul: () => Promise<boolean>, ms: number, ad: string): Promise<void> {
  const son = Date.now() + ms;
  while (Date.now() < son) {
    if (await kosul().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Beklenen olmadı: ${ad}`);
}

/** Nairobi'de dünün tarihi (YYYY-AA-GG): dosyanın anları belgenin açılışından önce (kâğıtta sayılıp sonra girilen sayım) */
function nairobiDun(): string {
  return new Date(Date.now() - 24 * 3_600_000).toLocaleDateString("en-CA", { timeZone: "Africa/Nairobi" });
}

// ── Veri ───────────────────────────────────────────────────────────────────────────────────────────────────────

interface Kisi {
  id: number;
  name: string;
  role: "manager" | "staff";
  sv: number;
}

async function hazirla(sql: postgres.Sql): Promise<{ mudur: Kisi; personel: Kisi; tuzla: Kisi }> {
  // Yeniden koşulabilir: önceki denemenin şubesi ve kişileri silinir; belgeye bağlı tablolar belgeden önce
  await sql`DELETE FROM magaza_stok_bolum_hareketleri WHERE belge_id IN (SELECT id FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE})`;
  await sql`DELETE FROM magaza_stok_cihazlari WHERE belge_id IN (SELECT id FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE})`;
  await sql`DELETE FROM magaza_stok_belge_satirlari WHERE belge_id IN (SELECT id FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE})`;
  await sql`DELETE FROM magaza_stok_okutmalari WHERE belge_id IN (SELECT id FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE})`;
  await sql`DELETE FROM magaza_stok_raf_kayitlari WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM magaza_stok_ozetleri WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM perakende_urunler WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM users WHERE email IN ${sql(EPOSTALAR)}`;
  await sql`DELETE FROM branches WHERE id = ${SUBE}`;
  await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order, country, currency, business_type, sector, locale, features)
            VALUES (${SUBE}, 'Karen E2E', 'fiziksel', 'asilpos', true, 44, 'KE', 'KES', 'perakende', 'ev_yasam', 'en', ${sql.array(["barkod", "varyant", "stok", "malkabul", "sayim"])})`;
  // Tuzla (kafe): başlangıç verisinde yoksa eklenir (yalnız bu yerel veritabanı)
  await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order, country, currency, business_type, locale, features)
            VALUES ('tuzla', 'Tuzla', 'fiziksel', 'asilpos', true, 0, 'TR', 'TRY', 'kafe', 'tr', ${sql.array(["siparis", "garson"])}) ON CONFLICT (id) DO NOTHING`;
  const kisi = async (name: string, email: string, role: Kisi["role"], sube = SUBE): Promise<Kisi> => {
    const [r] = await sql<{ id: number; session_version: number }[]>`
      INSERT INTO users (name, email, role, branch_id, password_hash) VALUES (${name}, ${email}, ${role}, ${sube}, 'x') RETURNING id, session_version`;
    return { id: r.id, name, role, sv: r.session_version };
  };
  const mudur = await kisi("Wanjiru", EPOSTALAR[0], "manager");
  const personel = await kisi("Otieno", EPOSTALAR[1], "staff");
  const tuzla = await kisi("Ayse", EPOSTALAR[2], "manager", "tuzla");
  const kategoriler = ["Bedroom > Bed Linen", "Bedroom > Pillows", "Bathroom > Towels", "Kitchen > Cookware", "Living > Cushions", "Living > Rugs"];
  const satirlar = Array.from({ length: URUN_SAYISI }, (_, i) => ({
    branch_id: SUBE,
    ad: `Product ${String(i + 1).padStart(4, "0")} ${["Beige", "Grey", "White", "Blue"][i % 4]}`,
    barkod: barkodOf(i + 1),
    sku: skuOf(i + 1),
    kategori_yolu: kategoriler[i % kategoriler.length],
    satis_birimi: i === 7 ? "metre" : "adet",
    fiyat: 100_00 + i,
  }));
  for (let i = 0; i < satirlar.length; i += 500) await sql`INSERT INTO perakende_urunler ${sql(satirlar.slice(i, i + 500))}`;
  return { mudur, personel, tuzla };
}

/** Sayım dosyası: "Count" sayfası, başlık ve satırlar */
async function xlsx(satirlar: unknown[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Count");
  ws.addRow(["Barcode", "SKU", "Quantity", "Counted at", "Section"]);
  for (const r of satirlar) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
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

const TELEFON = (w: number, h: number) => ({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "en-GB", acceptDownloads: true });
const BILGISAYAR = { viewport: { width: 1280, height: 900 }, locale: "en-GB", acceptDownloads: true };
/** Genişlikler: telefon ve tablet dokunmatik (kaba işaretçi: hedefler 44 px), bilgisayar fareyle */
const GENISLIKLER = [
  { w: 320, o: TELEFON(320, 640), dokunmatik: true },
  { w: 768, o: TELEFON(768, 1024), dokunmatik: true },
  { w: 1280, o: BILGISAYAR, dokunmatik: false },
] as const;

async function oturumlu(tarayici: Tarayici, imzala: (k: Kisi) => Promise<string>, cerez: string, k: Kisi, o: Record<string, unknown>): Promise<{ baglam: Baglam; sayfa: Sayfa }> {
  const baglam = await tarayici.newContext(o);
  // Derlenmiş sunucu çerezi `__Host-` önekiyle ve Secure ister; Chromium localhost'u güvenli sayar (magaza-sayim-e2e.ts)
  const guvenli = cerez.startsWith("__Host-");
  await baglam.addCookies([{ name: cerez, value: await imzala(k), url: guvenli ? BASE.replace(/^http:/, "https:") : BASE, httpOnly: true, secure: guvenli, sameSite: "Lax" }]);
  const sayfa = await baglam.newPage();
  sayfa.on("pageerror", (e) => hatalar.push(`sayfa hatası (${k.name}): ${e.message}`));
  await sayfa.addInitScript(() => {
    window.__uzunIsler = [];
    try {
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) window.__uzunIsler!.push(e.duration);
      }).observe({ type: "longtask", buffered: true });
    } catch {
      // longtask desteklenmiyor
    }
  });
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
  const alan = pencere ? ["dialog[open]"] : ["[data-sayim-dosya]", "[data-sayim-ekrani]"];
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
const satirSayisi = (sayfa: Sayfa) => sayfa.evaluate(() => document.querySelectorAll("[data-dosya-satiri]").length);
const kapaliMi = (sayfa: Sayfa, s: string) => sayfa.evaluate((x) => (document.querySelector(x) as HTMLButtonElement | null)?.disabled ?? null, s);

/** Dosyayı seçer (gizli input; `buffer` yerine yol verilirse diskteki dosya) ve önizlemeyi ya da dosya hatasını bekler; süre (ms) */
async function dosyaSec(sayfa: Sayfa, ad: string, buffer: Buffer | { yol: string }, mimeType = XLSX_TURU): Promise<number> {
  await sayfa.waitForSelector("[data-dosya-input]", { state: "attached" });
  // Önceki önizleme kalksın: yeni önizlemenin gelişi ayrı beklenir
  await sayfa.evaluate(() => document.querySelector("[data-dosya-onizleme]")?.setAttribute("data-eski", "1"));
  const t0 = Date.now();
  await sayfa.setInputFiles("[data-dosya-input]", Buffer.isBuffer(buffer) ? { name: ad, mimeType, buffer } : buffer.yol);
  await sayfa.waitForSelector("[data-dosya-onizleme]:not([data-eski]), [data-dosya-dosya-hatasi], [data-dosya-hata]", { timeout: 60_000 });
  return Date.now() - t0;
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
  const olcum: Record<string, number> = {};
  const geciciDizin = mkdtempSync(join(tmpdir(), "kp48c-e2e-"));
  try {
    console.log(`Veri: şube, üç kişi ve ${URUN_SAYISI.toLocaleString("tr-TR")} ürün`);
    const { mudur, personel, tuzla } = await hazirla(sql);
    sunucu = sunucuyuAc(env);
    await sunucuHazir();
    console.log(`Sunucu ${BASE}, Chromium ${tarayici.version()}`);
    const urunId = async (i: number) => (await sql<{ id: number }[]>`SELECT id FROM perakende_urunler WHERE branch_id = ${SUBE} AND barkod = ${barkodOf(i)}`)[0].id;

    // 1. Müdür açılış sayımı açar (320 px); bağlantı görünür; telefonla bir okutma
    console.log("1. Açılış sayımı (müdür, 320 px)");
    const m = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, mudur, TELEFON(320, 640));
    await m.sayfa.goto(`${BASE}${SAYIM_YOLU}/yeni`, { waitUntil: "networkidle" });
    await m.sayfa.waitForSelector("text=What will you count?");
    await m.sayfa.click("label:has-text('Opening count') input[type=checkbox]");
    await m.sayfa.getByRole("button", { name: "Start count" }).click();
    await m.sayfa.waitForURL(/\/panel\/magaza\/sayim\/\d+$/, { timeout: 20_000 });
    const belge = Number(/(\d+)$/.exec(m.sayfa.url())![1]);
    const [b0] = await sql<{ acilis: boolean; durum: string; acildi_at: Date }[]>`SELECT acilis, durum, acildi_at FROM magaza_stok_belgeleri WHERE id = ${belge}`;
    denetle(b0?.acilis === true && b0.durum === "sayiliyor", `açılış sayımı açıldı (#${belge}, ${b0?.durum})`);
    await m.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
    const baglanti = await m.sayfa.evaluate(() => {
      const a = document.querySelector("[data-sayim-dosya-baglantisi]");
      return a ? { metin: a.textContent?.trim() ?? "", href: a.getAttribute("href") } : null;
    });
    denetle(baglanti?.metin === "Load counts from a file" && baglanti.href === `${SAYIM_YOLU}/${belge}/dosya`, `müdürün sayım ekranında "Load counts from a file" (${JSON.stringify(baglanti)})`);
    await duzen(m.sayfa, "Sayım ekranı (müdür) 320 px");
    await ekran(m.sayfa, "sayim-ekrani-mudur-320");
    // Telefonla ürün 1: dosya üstüne ekler (uyarı)
    await m.sayfa.keyboard.type(barkodOf(1), { delay: 5 });
    await m.sayfa.keyboard.press("Enter");
    const u1 = await urunId(1);
    await bekle(async () => Number((await sql<{ n: string }[]>`SELECT count(*) AS n FROM magaza_stok_okutmalari WHERE belge_id = ${belge} AND urun_id = ${u1}`)[0].n) === 1, 20_000, "telefonun okutması yazılmadı");
    denetle(true, "telefonun okutması yazıldı (ürün 1)");

    // 2. Personel bağlantıyı görmez, sayfayı açamaz; Tuzla tek cümle
    console.log("2. Personel ve kafe");
    const p = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, personel, TELEFON(320, 640));
    await p.sayfa.goto(`${BASE}${SAYIM_YOLU}/${belge}`, { waitUntil: "networkidle" });
    await p.sayfa.waitForSelector("[data-sayim-ekrani]", { timeout: 30_000 });
    denetle(!(await varMi(p.sayfa, "[data-sayim-dosya-baglantisi]")), "personelin sayım ekranında bağlantı yok");
    await p.sayfa.goto(`${BASE}${SAYIM_YOLU}/${belge}/dosya`, { waitUntil: "networkidle" });
    denetle(!p.sayfa.url().includes("/dosya") && !(await varMi(p.sayfa, "[data-sayim-dosya]")), `personel dosya sayfasını açamaz (${p.sayfa.url().replace(BASE, "")})`);
    await p.baglam.close();
    const tz = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, tuzla, TELEFON(320, 640));
    await tz.sayfa.goto(`${BASE}${SAYIM_YOLU}/${belge}/dosya`, { waitUntil: "networkidle" });
    const tzMetin = (await metinOf(tz.sayfa, "main")).replace(/\s+/g, " ");
    const tzCumle = /Bu şube mağaza değil[^.]*\./.exec(tzMetin)?.[0];
    denetle(!(await varMi(tz.sayfa, "[data-sayim-dosya]")) && !!tzCumle, `kafede dosya sayfası tek cümle ("${tzCumle ?? tzMetin.slice(0, 100)}")`);
    await tz.baglam.close();

    // 3. Bağlantıyla dosya sayfası; şablon
    console.log("3. Dosya sayfası ve şablon (müdür, 320 px)");
    await m.sayfa.click("[data-sayim-dosya-baglantisi]");
    await m.sayfa.waitForURL(/\/dosya$/, { timeout: 20_000 });
    await m.sayfa.waitForSelector("[data-sayim-dosya]");
    await ingilizce(m.sayfa, "Dosya sayfası");
    await duzen(m.sayfa, "Dosya sayfası 320 px");
    await ekran(m.sayfa, "dosya-sayfasi-320");
    const [indirme] = await Promise.all([m.sayfa.waitForEvent("download", { timeout: 30_000 }), m.sayfa.click("[data-dosya-sablon]")]);
    const sablonYolu = await indirme.path();
    const sablon = sablonYolu ? readFileSync(sablonYolu, "utf8") : "";
    denetle(indirme.suggestedFilename() === "count-template.csv" && sablon === "﻿Barcode,SKU,Quantity,Counted at,Section\r\n", `şablon: başlıklı CSV, İngilizce, BOM'lu (${indirme.suggestedFilename()}, ${JSON.stringify(sablon.slice(0, 60))})`);

    // 4. 3.500 satırlık XLSX
    console.log("4. 3.500 satırlık dosya (320 px)");
    const dun = nairobiDun();
    const an = `${dun} 18:30`;
    const buyuk: unknown[][] = [];
    for (let i = 1; i <= 3_496; i++) if (i !== 8) buyuk.push([barkodOf(i), null, (i % 5) + 1, an, `Aisle ${i % 10}`]);
    buyuk.push([barkodOf(8), null, 2, an, "Aisle 8"]); // metre: adetle sayılmaz
    buyuk.push([barkodOf(99_999), null, 3, an, "Aisle 9"]); // katalogda yok
    buyuk.push([barkodOf(3_498), null, "2.5", an, null]); // kesirli
    buyuk.push([barkodOf(3_499), null, 0, an, null]); // sıfır: uyarı, yazılmaz
    buyuk.push([null, skuOf(3_500), 4, an, null]); // barkodsuz: stok koduyla
    denetle(buyuk.length === 3_500, `dosya 3.500 satır (${buyuk.length})`);
    const buyukDosya = await xlsx(buyuk);
    await m.sayfa.evaluate(() => void (window.__uzunIsler!.length = 0));
    olcum.onizlemeMs = await dosyaSec(m.sayfa, "opening-count.xlsx", buyukDosya);
    olcum.onizlemeEnUzunIsMs = Math.round(Math.max(0, ...(await m.sayfa.evaluate(() => window.__uzunIsler!.slice()))));
    console.log(`  önizleme ${olcum.onizlemeMs} ms (seçimden çizime), en uzun iş ${olcum.onizlemeEnUzunIsMs} ms`);
    denetle(olcum.onizlemeMs < 5_000, `3.500 satırın önizlemesi 5 sn'den kısa (${olcum.onizlemeMs} ms)`);
    const sayac = { gecerli: await sayacOf(m.sayfa, "gecerli"), uyari: await sayacOf(m.sayfa, "uyari"), hata: await sayacOf(m.sayfa, "hata"), urun: await sayacOf(m.sayfa, "urun"), adet: await sayacOf(m.sayfa, "adet") };
    denetle(sayac.hata === 3 && sayac.uyari === 2 && sayac.gecerli === 3_495 && sayac.urun === 3_496, `sayaçlar: 3 sorunlu, 2 uyarılı, 3.495 geçerli, 3.496 ürün (${JSON.stringify(sayac)})`);
    const ilkler = await m.sayfa.evaluate(() => [...document.querySelectorAll("[data-dosya-satiri]")].slice(0, 5).map((x) => ({ durum: x.getAttribute("data-dosya-satiri"), metin: x.textContent ?? "" })));
    denetle(ilkler.slice(0, 3).every((x) => x.durum === "hata") && ilkler[3]?.durum === "uyari", `önce sorunlu, sonra uyarılı satırlar (${ilkler.map((x) => x.durum).join(", ")})`);
    const bilinmeyen = ilkler.find((x) => x.metin.includes(barkodOf(99_999)));
    denetle(!!bilinmeyen && /Unknown barcode: not in this shop's catalogue/.test(bilinmeyen.metin), `bilinmeyen barkod nedeniyle listelenir ("${bilinmeyen?.metin.slice(0, 120)}")`);
    denetle(ilkler.some((x) => /not counted in units/.test(x.metin)) && ilkler.some((x) => /fraction/.test(x.metin)), "metre ve kesirli adet nedenleriyle");
    const uyarilar = await m.sayfa.evaluate(() => [...document.querySelectorAll("[data-dosya-satiri='uyari']")].map((x) => x.textContent ?? ""));
    denetle(uyarilar.some((x) => /Already counted in this count: 1\. The file adds to it/.test(x)) && uyarilar.some((x) => /Zero is not written/.test(x)), "uyarılar: telefonun saydığı ürün ve sıfır");
    denetle(/Counted at: .*18:30/.test(await metinOf(m.sayfa, "[data-dosya-aralik]")), `sayım zamanı şubenin saatiyle (${await metinOf(m.sayfa, "[data-dosya-aralik]")})`);
    denetle((await satirSayisi(m.sayfa)) === 200, `ilk 200 satır çizildi (${await satirSayisi(m.sayfa)})`);
    await m.sayfa.click("[data-dosya-daha-fazla]");
    await m.sayfa.waitForFunction(() => document.querySelectorAll("[data-dosya-satiri]").length === 400, undefined, { timeout: 10_000 });
    denetle(/3,100 rows left/.test(await metinOf(m.sayfa, "[data-dosya-daha-fazla]")), `"Show more" ile 400 satır (${await metinOf(m.sayfa, "[data-dosya-daha-fazla]")})`);
    denetle((await kapaliMi(m.sayfa, "[data-dosya-yukle]")) === true, "atla kutusu işaretlenmeden yükleme kapalı");
    denetle(/Skip the 3 rows with problems and load the rest/.test(await metinOf(m.sayfa, "[data-dosya-atla]")), "atla kutusunun metni");
    await duzen(m.sayfa, "Önizleme (3.500 satır) 320 px");
    await ekran(m.sayfa, "onizleme-3500-320");
    await m.sayfa.click("[data-dosya-atla] input[type=checkbox]");
    denetle((await kapaliMi(m.sayfa, "[data-dosya-yukle]")) === false && /Load 3,496 rows into the count/.test(await metinOf(m.sayfa, "[data-dosya-yukle]")), `kutu işaretlenince "Load 3,496 rows into the count" açık`);
    // Çift tıklama: tek yükleme (ikincisi "changed" hatası vermez)
    const t0 = Date.now();
    await m.sayfa.click("[data-dosya-yukle]", { clickCount: 2 });
    await m.sayfa.waitForSelector("[data-dosya-sonuc], [data-dosya-hata]", { timeout: 60_000 });
    olcum.yuklemeMs = Date.now() - t0;
    console.log(`  yükleme ${olcum.yuklemeMs} ms`);
    await new Promise((r) => setTimeout(r, 1_000));
    denetle(!(await varMi(m.sayfa, "[data-dosya-hata]")), `çift tıklamada hata yok (${await metinOf(m.sayfa, "[data-dosya-hata]")})`);
    denetle(/3,496 rows written, 0 already loaded before, 4 skipped/.test(await metinOf(m.sayfa, "[data-dosya-sonuc]")), `sonuç: ${await metinOf(m.sayfa, "[data-dosya-sonuc]")}`);
    const odak = await m.sayfa.evaluate(() => {
      const k = document.querySelector("[data-dosya-sonuc]")!;
      const r = k.getBoundingClientRect();
      return { odakta: document.activeElement === k, gorunur: r.top < window.innerHeight && r.bottom > 0 };
    });
    denetle(odak.odakta && odak.gorunur, `sonuç görünür alanda ve odakta (${JSON.stringify(odak)})`);
    denetle((await metinOf(m.sayfa, "[data-dosya-canli]")).includes("3,496 rows written"), "sonuç canlı bölgede (aria-live)");
    const olaylar = await sql<{ n: string; cihaz: string; en_erken: Date; ad: string }[]>`
      SELECT count(*) AS n, min(cihaz) AS cihaz, min(zaman) AS en_erken, min(cihaz_adi) AS ad FROM magaza_stok_okutmalari WHERE belge_id = ${belge} AND cihaz LIKE 'dosya:%'`;
    const beklenenAn = new Date(`${dun}T15:30:00Z`);
    denetle(Number(olaylar[0].n) === 3_496 && /^dosya:[0-9a-f]{16}$/.test(olaylar[0].cihaz) && olaylar[0].ad === "opening-count.xlsx", `veritabanında 3.496 olay, cihaz dosyanın anahtarı, adı dosyanın adı (${olaylar[0].n}, ${olaylar[0].cihaz}, ${olaylar[0].ad})`);
    denetle(new Date(olaylar[0].en_erken).getTime() === beklenenAn.getTime() && beklenenAn < new Date(b0.acildi_at), `olayın anı dosyadaki an, belgenin açılışından önce (${new Date(olaylar[0].en_erken).toISOString()} < ${new Date(b0.acildi_at).toISOString()})`);
    await duzen(m.sayfa, "Sonuç 320 px");
    await ekran(m.sayfa, "sonuc-320");
    // Sayıma dönüş: ilerleme dosyanın ürünlerini sayar
    await m.sayfa.click("[data-dosya-sayima-don]");
    await m.sayfa.waitForURL(new RegExp(`/sayim/${belge}$`), { timeout: 20_000 });
    await m.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
    await bekle(async () => (await metinOf(m.sayfa, "[data-ilerleme-urun]")).replace(/\D/g, "") === "3496", 15_000, "ilerleme").catch(() => {});
    denetle((await metinOf(m.sayfa, "[data-ilerleme-urun]")).replace(/\D/g, "") === "3496", `sayım ekranının ilerlemesi 3.496 ürün (${await metinOf(m.sayfa, "[data-ilerleme-urun]")})`);

    // 5. Aynı dosya yeniden: yazılacak yok
    console.log("5. Aynı dosya yeniden");
    await m.sayfa.goto(`${BASE}${SAYIM_YOLU}/${belge}/dosya`, { waitUntil: "networkidle" });
    denetle((await m.sayfa.evaluate(() => document.querySelectorAll("[data-dosya-listesi-satiri='yuklendi']").length)) === 1, "yüklenen dosya listede");
    await dosyaSec(m.sayfa, "opening-count.xlsx", buyukDosya);
    denetle(
      (await varMi(m.sayfa, "[data-dosya-yuklenecek-yok]")) && /already loaded/.test(await metinOf(m.sayfa, "[data-dosya-yukle]")) && (await kapaliMi(m.sayfa, "[data-dosya-yukle]")) === true,
      `aynı dosya: "${await metinOf(m.sayfa, "[data-dosya-yukle]")}", düğme kapalı`,
    );
    denetle(/3,496 rows were already loaded/.test(await metinOf(m.sayfa, "[data-dosya-onceden]")), "önceden yüklenen satırlar söylenir");

    // 6. Geri alma
    console.log("6. Dosyayı geri al (320 px)");
    await m.sayfa.click("[data-dosya-geri-al]");
    await m.sayfa.waitForSelector("dialog[open] [data-dosya-geri-onay]");
    denetle(/The 3,496 rows of opening-count\.xlsx are taken out of the count/.test(await metinOf(m.sayfa, "[data-dosya-geri-metni]")), `onay penceresi (${await metinOf(m.sayfa, "[data-dosya-geri-metni]")})`);
    await ingilizce(m.sayfa, "Geri alma penceresi");
    await duzen(m.sayfa, "Geri alma penceresi 320 px");
    await ekran(m.sayfa, "geri-alma-320");
    await m.sayfa.click("dialog[open] [data-dosya-geri-onay]");
    await m.sayfa.waitForSelector("[data-dosya-listesi-satiri='geri_alindi']", { timeout: 60_000 });
    const toplam = await sql<{ t: string; geri: string }[]>`
      SELECT coalesce(sum(adet), 0) AS t, count(*) FILTER (WHERE geri_alinan IS NOT NULL) AS geri FROM magaza_stok_okutmalari WHERE belge_id = ${belge} AND cihaz LIKE 'dosya:%'`;
    denetle(Number(toplam[0].t) === 0 && Number(toplam[0].geri) === 3_496, `geri alındı: dosyanın toplamı 0, 3.496 geri alma olayı (${toplam[0].t}, ${toplam[0].geri})`);
    denetle(/3,496 rows undone/.test(await metinOf(m.sayfa, "[data-dosya-duyuru]")) && /Undone/.test(await metinOf(m.sayfa, "[data-dosya-listesi-satiri='geri_alindi']")), "geri almanın duyurusu ve listede Undone");
    denetle(!(await varMi(m.sayfa, "[data-dosya-geri-al]")), "geri alınmış dosyada Undo yok");
    // Ekrandaki önizleme geri almadan sonra yeniden kurulur (aynı dosya artık "önceden yüklendi" değil)
    const yeniden = await m.sayfa
      .waitForFunction(() => !!document.querySelector("[data-dosya-onizleme]") && !document.querySelector("[data-dosya-yuklenecek-yok]"), undefined, { timeout: 30_000 })
      .then(() => true)
      .catch(() => false);
    denetle(yeniden && (await sayacOf(m.sayfa, "hata")) === 3 && /Load 3,496 rows/.test(await metinOf(m.sayfa, "[data-dosya-yukle]")), `ekrandaki önizleme yeniden kuruldu: dosya yeniden yüklenebilir (${await metinOf(m.sayfa, "[data-dosya-yukle]")})`);
    const telefon = Number((await sql<{ t: string }[]>`SELECT coalesce(sum(adet), 0) AS t FROM magaza_stok_okutmalari WHERE belge_id = ${belge} AND cihaz NOT LIKE 'dosya:%'`)[0].t);
    denetle(telefon === 1, `telefonun okutması geri almadan etkilenmedi (${telefon})`);
    await duzen(m.sayfa, "Geri alındı 320 px");
    await ekran(m.sayfa, "geri-alindi-320");
    await m.baglam.close();

    // 7. Hatalı 20 satır: üç genişlik; 768 px'te özet tutmaz → Preview again → yükle
    console.log("7. Hatalı 20 satır (320, 768, 1280 px)");
    const kucuk: unknown[][] = [
      ...Array.from({ length: 15 }, (_, i) => [barkodOf(100 + i), null, 2, `${dun.split("-").reverse().join("/")} 09:${String(10 + i)}`, "Front"]),
      [barkodOf(88_888), null, 1, an, null],
      [barkodOf(77_777), null, 1, an, null],
      [barkodOf(200), null, "1,5", an, null],
      [barkodOf(201), null, 0, an, null],
      [barkodOf(202), null, 1, "2099-01-01 10:00", null],
    ];
    const kucukDosya = await xlsx(kucuk);
    // 768 px en sonda: yükleyen o (1280 px dosyanın bilinmeyen barkodunu henüz görür)
    for (const g of [GENISLIKLER[0], GENISLIKLER[2], GENISLIKLER[1]]) {
      const x = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, mudur, g.o);
      await x.sayfa.goto(`${BASE}${SAYIM_YOLU}/${belge}/dosya`, { waitUntil: "networkidle" });
      await dosyaSec(x.sayfa, "shelf-count.xlsx", kucukDosya);
      const sorunlu = await x.sayfa.evaluate(() => [...document.querySelectorAll("[data-dosya-satiri='hata']")].map((e) => e.textContent ?? ""));
      denetle(sorunlu.length === 4 && sorunlu.some((t) => /Unknown barcode/.test(t)) && sorunlu.some((t) => /in the future/.test(t)), `${g.w} px: 4 sorunlu satır nedenleriyle`);
      await duzen(x.sayfa, `Hatalı 20 satır ${g.w} px`, g.dokunmatik);
      await ekran(x.sayfa, `hatali-20-${g.w}`);
      if (g.w === 768) {
        await x.sayfa.click("[data-dosya-atla] input[type=checkbox]");
        // Önizlemeden sonra katalog değişir: bilinmeyen barkodun ürünü eklenir
        await sql`INSERT INTO perakende_urunler (branch_id, ad, barkod, kategori_yolu, satis_birimi, fiyat) VALUES (${SUBE}, 'Late Product', ${barkodOf(88_888)}, 'Living > Rugs', 'adet', 10000)`;
        await x.sayfa.click("[data-dosya-yukle]");
        await x.sayfa.waitForSelector("[data-dosya-hata='degisti']", { timeout: 30_000 });
        await new Promise((r) => setTimeout(r, 500));
        const h = await x.sayfa.evaluate(() => {
          const k = document.querySelector("[data-dosya-hata]")!;
          const r = k.getBoundingClientRect();
          return { metin: k.textContent ?? "", gorunur: r.top >= 0 && r.bottom <= window.innerHeight, odak: document.activeElement?.hasAttribute("data-dosya-yeniden-onizle") ?? false };
        });
        denetle(/The count or the file changed: preview again/.test(h.metin) && h.gorunur && h.odak, `özet tutmadı: hata görünür alanda, odak Preview again'de (${JSON.stringify(h)})`);
        await ekran(x.sayfa, "degisti-768");
        const yazilan = async () => Number((await sql<{ n: string }[]>`SELECT count(*) AS n FROM magaza_stok_okutmalari WHERE belge_id = ${belge} AND cihaz_adi = 'shelf-count.xlsx'`)[0].n);
        denetle((await yazilan()) === 0, "özet tutmayınca hiçbir şey yazılmadı");
        await x.sayfa.click("[data-dosya-yeniden-onizle]");
        await x.sayfa.waitForFunction(() => document.querySelector("[data-dosya-sayac='hata']")?.getAttribute("data-n") === "3", undefined, { timeout: 30_000 });
        denetle(true, "yeniden önizlendi: sorunlu satır 3");
        await x.sayfa.click("[data-dosya-atla] input[type=checkbox]");
        await x.sayfa.click("[data-dosya-yukle]");
        await x.sayfa.waitForSelector("[data-dosya-sonuc]", { timeout: 30_000 });
        denetle((await yazilan()) === 16 && /16 rows written/.test(await metinOf(x.sayfa, "[data-dosya-sonuc]")), `768 px'te yüklendi: 16 satır (${await yazilan()})`);
        await duzen(x.sayfa, "Sonuç 768 px", g.dokunmatik);
        await ekran(x.sayfa, "sonuc-768");
      }
      await x.baglam.close();
    }

    // 8. Ağ ve disk: diskte değişen dosya, düşen liste isteği, düşen geri alma; sonra sayım kapanır
    console.log("8. Ağ ve disk (320 px)");
    const y = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, mudur, TELEFON(320, 640));
    // Sıradaki sunucu eylemi isteklerinden (POST, next-action) seçileni düşürür: bağlantı o anda kopmuş gibi
    let kes: null | ((cokParcali: boolean) => boolean) = null;
    await y.sayfa.route("**/*", async (rota, istek) => {
      const h = istek.headers();
      if (istek.method() === "POST" && h["next-action"] && kes?.(/multipart\/form-data/i.test(h["content-type"] ?? ""))) {
        kes = null;
        await rota.abort("internetdisconnected");
      } else await rota.continue();
    });
    await y.sayfa.goto(`${BASE}${SAYIM_YOLU}/${belge}/dosya`, { waitUntil: "networkidle" });
    // Ekran boşta: yüklemeden sonraki liste isteği de bitti (düğmeler iş sürerken kapalı; dosya ancak boştayken seçilir)
    const bosta = () => y.sayfa.waitForFunction(() => (document.querySelector("[data-dosya-sec]") as HTMLButtonElement | null)?.disabled === false, undefined, { timeout: 30_000 });
    const listeSayisi = () => y.sayfa.evaluate(() => Number(document.querySelector("[data-dosya-listesi]")?.getAttribute("data-dosya-listesi") ?? -1));
    const dosyaOlaylari = async (ad: string) => Number((await sql<{ n: string }[]>`SELECT coalesce(sum(adet), 0) AS n FROM magaza_stok_okutmalari WHERE belge_id = ${belge} AND cihaz_adi = ${ad}`)[0].n);
    // 8a. Önizlemeden sonra dosya diskte değişir (tablo programında düzeltilip kaydedildi): önizlenen baytlar yüklenir
    const rafYolu = join(geciciDizin, "aisle-12.xlsx");
    writeFileSync(rafYolu, await xlsx([300, 301, 302].map((i) => [barkodOf(i), null, 2, an, "Aisle 12"])));
    await dosyaSec(y.sayfa, "aisle-12.xlsx", { yol: rafYolu });
    denetle((await sayacOf(y.sayfa, "gecerli")) === 3, "diskteki dosya önizlendi: 3 geçerli satır");
    await new Promise((r) => setTimeout(r, 1_100));
    writeFileSync(rafYolu, await xlsx([300, 301, 302, 303].map((i) => [barkodOf(i), null, 5, an, "Aisle 12"])));
    await y.sayfa.click("[data-dosya-yukle]");
    await y.sayfa.waitForSelector("[data-dosya-sonuc], [data-dosya-hata]", { timeout: 30_000 });
    denetle(
      !(await varMi(y.sayfa, "[data-dosya-hata]")) && /3 rows written/.test(await metinOf(y.sayfa, "[data-dosya-sonuc]")) && (await dosyaOlaylari("aisle-12.xlsx")) === 6,
      `diskte değişen dosya: önizlenen 3 satır yüklendi, hata yok (${(await metinOf(y.sayfa, "[data-dosya-hata], [data-dosya-sonuc]")).slice(0, 80)}; adet ${await dosyaOlaylari("aisle-12.xlsx")})`,
    );
    // 8b. Yükleme olur, ardından liste isteği düşer: sonuç yerinde ve odakta, listede ikincil not
    await bosta();
    const onceki = await listeSayisi();
    await dosyaSec(y.sayfa, "aisle-13.xlsx", await xlsx([310, 311].map((i) => [barkodOf(i), null, 1, an, "Aisle 13"])));
    kes = (cokParcali) => !cokParcali;
    await y.sayfa.click("[data-dosya-yukle]");
    await y.sayfa.waitForSelector("[data-dosya-sonuc], [data-dosya-hata]", { timeout: 30_000 });
    await bosta();
    const b8 = await y.sayfa.evaluate(() => {
      const k = document.querySelector("[data-dosya-sonuc]");
      const r = k?.getBoundingClientRect();
      return { hata: document.querySelector("[data-dosya-hata]")?.textContent ?? null, sonuc: k?.textContent ?? "", odakta: !!k && document.activeElement === k, gorunur: !!r && r.top < window.innerHeight && r.bottom > 0, not: !!document.querySelector("[data-dosya-liste-bayat]") };
    });
    denetle(
      b8.hata === null && /2 rows written/.test(b8.sonuc) && b8.odakta && b8.gorunur && b8.not && (await listeSayisi()) === onceki && (await dosyaOlaylari("aisle-13.xlsx")) === 2,
      `liste isteği düştü: genel hata yok, sonuç görünür ve odakta, listede not (${JSON.stringify(b8)})`,
    );
    await duzen(y.sayfa, "Liste yenilenemedi 320 px");
    await ekran(y.sayfa, "liste-yenilenemedi-320");
    await y.sayfa.click("[data-dosya-listeyi-yenile]");
    await bekle(async () => (await listeSayisi()) === onceki + 1 && !(await varMi(y.sayfa, "[data-dosya-liste-bayat]")), 15_000, "liste yenilenmedi").catch(() => {});
    denetle((await listeSayisi()) === onceki + 1 && !(await varMi(y.sayfa, "[data-dosya-liste-bayat]")), `"Refresh the list": yeni dosya listede, not kalktı (${await listeSayisi()})`);
    // 8c. Geri alma isteği düşer: pencere kapanır, yapılmış olabileceği ve kod görünür alanda ve odakta; istek gitmedi, hiçbir şey geri alınmaz
    const cihaz13 = (await sql<{ c: string }[]>`SELECT min(cihaz) AS c FROM magaza_stok_okutmalari WHERE belge_id = ${belge} AND cihaz_adi = 'aisle-13.xlsx'`)[0].c;
    const geriDugmesi = `[data-dosya-geri-al='${cihaz13}']`;
    await y.sayfa.click(geriDugmesi);
    await y.sayfa.waitForSelector("dialog[open] [data-dosya-geri-onay]");
    kes = (cokParcali) => !cokParcali;
    await y.sayfa.click("dialog[open] [data-dosya-geri-onay]");
    await y.sayfa.waitForSelector("[data-dosya-hata]", { timeout: 30_000 });
    await new Promise((r) => setTimeout(r, 500));
    const g8 = await y.sayfa.evaluate(() => {
      const k = document.querySelector("[data-dosya-hata]")!;
      const r = k.getBoundingClientRect();
      const ust = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 20));
      return { metin: k.textContent ?? "", pencere: !!document.querySelector("dialog[open]"), gorunur: r.top >= 0 && r.bottom <= window.innerHeight, odak: k.contains(document.activeElement), ustte: !!ust && k.contains(ust) };
    });
    denetle(
      /it may have been saved\. .+\(P-202\)/.test(g8.metin) && !g8.pencere && g8.gorunur && g8.odak && g8.ustte,
      `geri alma isteği düştü: pencere kapandı, hata görünür alanda, odakta ve üstte (${JSON.stringify(g8)})`,
    );
    denetle((await dosyaOlaylari("aisle-13.xlsx")) === 2, "düşen geri alma hiçbir şey geri almadı");
    await ekran(y.sayfa, "geri-alinamadi-320");
    await y.sayfa.click(geriDugmesi);
    await y.sayfa.waitForSelector("dialog[open] [data-dosya-geri-onay]");
    await y.sayfa.click("dialog[open] [data-dosya-geri-onay]");
    await bekle(async () => !(await varMi(y.sayfa, geriDugmesi)), 30_000, "yeniden denenen geri alma").catch(() => {});
    denetle(!(await varMi(y.sayfa, "[data-dosya-hata]")) && /2 rows undone/.test(await metinOf(y.sayfa, "[data-dosya-duyuru]")) && (await dosyaOlaylari("aisle-13.xlsx")) === 0, "yeniden denenince geri alındı");
    // 8d. Önizlemedeyken sayım başka yerden kapanır (telefonda Bitir): "Load" kapalı yanıtı alır, dosya seçme düğmeleri kalkar
    await bosta();
    await dosyaSec(y.sayfa, "aisle-14.xlsx", await xlsx([[barkodOf(320), null, 1, an, null], [barkodOf(66_666), null, 1, an, null]]));
    denetle((await varMi(y.sayfa, "[data-dosya-onizleme] [data-dosya-baska]")) && (await varMi(y.sayfa, "[data-dosya-atla]")), "sayım sürerken önizlemede dosya seçme düğmesi ve atla kutusu var");
    await y.sayfa.click("[data-dosya-atla] input[type=checkbox]");
    await sql`UPDATE magaza_stok_belgeleri SET durum = 'incelemede', surum = surum + 1 WHERE id = ${belge}`;
    await y.sayfa.click("[data-dosya-yukle]");
    await y.sayfa.waitForSelector("[data-dosya-hata='kapali']", { timeout: 30_000 });
    const k8 = await y.sayfa.evaluate(() => ({
      girdi: !!document.querySelector("[data-dosya-input]"),
      baska: document.querySelectorAll("[data-dosya-baska]").length,
      atla: !!document.querySelector("[data-dosya-atla]"),
      yukle: (document.querySelector("[data-dosya-yukle]") as HTMLButtonElement | null)?.disabled ?? null,
    }));
    denetle(!k8.girdi && k8.baska === 0 && !k8.atla && k8.yukle === true, `sayım kapandı: girdi, dosya seçme düğmesi ve atla kutusu yok, Load kapalı (${JSON.stringify(k8)})`);
    await duzen(y.sayfa, "Sayım kapandı 320 px");
    await ekran(y.sayfa, "sayim-kapandi-320");
    await y.baglam.close();

    console.log(`\nÖlçüm: ${JSON.stringify(olcum)}`);
  } finally {
    rmSync(geciciDizin, { recursive: true, force: true });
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
