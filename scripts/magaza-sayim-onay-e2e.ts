/**
 * Mağaza sayımının bitişi ve onayının gerçek tarayıcı denemesi (KP-48b; docs/MAGAZA-STOK.md › Bitiş ve onay ekranı). Panelin
 * derlenmiş hali (`next build`) kendi portunda ve kendi veritabanında açılır; Chromium (Playwright) iki telefon, müdür ve kasa
 * (KP-46b'nin imzalı uçlarıyla, testlerin imza yardımcısı) ile:
 *
 * 1. Personel (320 px) sayım açar ve okutur; ikinci telefon (Kamau) aynı rafta aynı ürünü okutur, sonra bağlantısı gönderimin
 *    ortasında kopar (kuyruğunda okutma kalır, panel bunu telefonun bildiriminden bilir).
 * 2. Personel Bitir'e basar: pencere cihazları kişi ve cihaz adıyla gösterir, "Kamau (…) may still be scanning" der (uyarır,
 *    engellemez); bitirince okutma kutusu kapanır, "The count is finished, a manager will approve it" görünür.
 * 3. Kamau'nun kuyruğu geç gelen olarak gider; kasa imzalı uçla sonucu gönderir (beklenen, fark, sayılmayanlar).
 * 4. Müdür fark listesini görür (1280 px tablo, 320 px kart): süzgeçler, "iki kez sayılmış olabilir", sayılmayanlar, bilinmeyen.
 * 5. Onay: seçim yapılmadan düğme kapalı; Sıfırla ile onay; kasa "uygulandı" bildirir; durum "Applied at the till", uygulanmayan
 *    satır görünür, Geri çek yok.
 * 6. Geri çekme ve iptal yolları (pencere, hazır neden).
 * 7. Kör sayım: kasanın ayırt edici sayıları veritabanındayken personelin sayfası (HTML ve RSC yükü), listesi ve uçları o
 *    sayıları ve beklenen/fark anahtarını taşımaz; müdürün sayfası taşır.
 * 8. Düzen: 320 px ve 1280 px'te yatay taşma yok, dokunmatik hedefler en az 44 px; İngilizce şubede Türkçe harf yok.
 * 9. Farkın para değeri (KP-24b): yönetici (şube çereziyle) fark özetinde eksiğin, fazlanın ve net değeri, tabloda ve kartta
 *    satırın değerini, onay penceresinde değeri ve (Sıfırla seçiliyse) sıfırlanacakların değerini KES ile görür; maliyeti
 *    girilmemiş ürün notu; uygulanmış sayımda da. Müdürün sayfası, RSC yükü ve penceresi değer ve maliyet taşımaz. Yöneticinin
 *    ekranı 320, 768 ve 1280 px'te taşmaz.
 *
 *   createdb lm_onay_e2e
 *   DATABASE_URL=postgres://localhost/lm_onay_e2e npm run build        # göçler ve başlangıç verisi (yerel)
 *   E2E_DATABASE_URL=postgres://localhost/lm_onay_e2e npx tsx scripts/magaza-sayim-onay-e2e.ts
 *
 * Seçenekler (ortam): E2E_PORT (3918), E2E_EKRAN (ekran görüntülerinin klasörü; verilmezse alınmaz). Playwright panelin
 * bağımlılığı değil: projede yoksa NODE_PATH'teki kurulum kullanılır. Saf kurallar tests/magaza-sayim-onay.test.ts, eylemler
 * ve uçlar tests/magaza-sayim-onay-db.test.ts.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import postgres from "postgres";

import { yalnizBuAdres } from "../src/server/db/adres";
import { isLocalDbUrl } from "./test-db";

const root = process.cwd();
const yukle = createRequire(join(root, "package.json"));

const DB_URL = process.env.E2E_DATABASE_URL?.trim();
const PORT = Number(process.env.E2E_PORT ?? 3918);
const BASE = `http://localhost:${PORT}`;
const EKRAN = process.env.E2E_EKRAN?.trim() || null;
const SUBE = "e2e-onay";
const KASA = "KASA-e2e-onay";
const SAYIM_YOLU = "/panel/magaza/sayim";
const OLAY_UCU = "**/api/magaza/sayim/olaylar";
/** Kasanın ayırt edici sayıları (beklenen; kör sayım denetimi) */
const KOR = { b1: 98_761, b2: 98_762, sayilmayan: 98_763 };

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
  reload(o?: Record<string, unknown>): Promise<unknown>;
  url(): string;
  evaluate<T, A = undefined>(f: (a: A) => T | Promise<T>, a?: A): Promise<T>;
  waitForFunction<A>(f: (a: A) => unknown, a?: A, o?: Record<string, unknown>): Promise<unknown>;
  waitForURL(re: RegExp, o?: Record<string, unknown>): Promise<void>;
  waitForSelector(s: string, o?: Record<string, unknown>): Promise<unknown>;
  click(s: string, o?: Record<string, unknown>): Promise<void>;
  getByRole(rol: string, o: Record<string, unknown>): { click(): Promise<void>; first(): { click(): Promise<void> } };
  keyboard: { type(t: string, o?: { delay?: number }): Promise<void>; press(k: string): Promise<void> };
  fill(s: string, v: string): Promise<void>;
  screenshot(o: Record<string, unknown>): Promise<unknown>;
  route(desen: string, f: (r: { abort(): Promise<void>; continue(): Promise<void> }) => void): Promise<void>;
  unroute(desen: string): Promise<void>;
  on(olay: "pageerror", f: (e: Error) => void): void;
  $$(s: string): Promise<Oge[]>;
  close(): Promise<void>;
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

// ── Yardımcılar ────────────────────────────────────────────────────────────────────────────────────────────────────

const hatalar: string[] = [];
function denetle(kosul: unknown, metin: string): void {
  if (kosul) console.log(`  ✓ ${metin}`);
  else {
    console.log(`  ✗ ${metin}`);
    hatalar.push(metin);
  }
}

function ean13(govde12: string): string {
  let t = 0;
  for (let i = 0; i < 12; i++) t += Number(govde12[i]) * (i % 2 ? 3 : 1);
  return govde12 + String((10 - (t % 10)) % 10);
}
const barkodOf = (i: number) => ean13(`628${String(i).padStart(9, "0")}`);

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
  role: "admin" | "manager" | "staff";
  sv: number;
}

/** Alış maliyetleri (alt birimde; KP-24b): 1. ürün (eksik) ve 20. ürün (sayılmayan) girilmiş, ötekiler boş */
const MALIYET: Readonly<Record<number, number>> = { 1: 1_234_00, 20: 500_00 };

async function hazirla(sql: postgres.Sql): Promise<{ yonetici: Kisi; mudur: Kisi; personel: Kisi; personel2: Kisi; urun: Map<string, number> }> {
  await sql`DELETE FROM magaza_stok_bolum_hareketleri WHERE belge_id IN (SELECT id FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE})`;
  await sql`DELETE FROM magaza_stok_cihazlari WHERE belge_id IN (SELECT id FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE})`;
  await sql`DELETE FROM magaza_stok_belge_satirlari WHERE belge_id IN (SELECT id FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE})`;
  await sql`DELETE FROM magaza_stok_okutmalari WHERE belge_id IN (SELECT id FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE})`;
  await sql`DELETE FROM magaza_stok_raf_kayitlari WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM magaza_stok_ozetleri WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM perakende_urunler WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM branch_settings WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM users WHERE email IN ('e2e-onay-yonetici@ornek.test', 'e2e-onay-mudur@ornek.test', 'e2e-onay-personel@ornek.test', 'e2e-onay-personel2@ornek.test')`;
  await sql`DELETE FROM branches WHERE id = ${SUBE}`;
  await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order, country, currency, business_type, sector, locale, features)
            VALUES (${SUBE}, 'Westlands E2E', 'fiziksel', 'asilpos', true, 41, 'KE', 'KES', 'perakende', 'ev_yasam', 'en', ${sql.array(["barkod", "varyant", "stok", "malkabul", "sayim"])})`;
  const kisi = async (name: string, email: string, role: Kisi["role"]): Promise<Kisi> => {
    const [r] = await sql<{ id: number; session_version: number }[]>`
      INSERT INTO users (name, email, role, branch_id, password_hash) VALUES (${name}, ${email}, ${role}, ${role === "admin" ? null : SUBE}, 'x') RETURNING id, session_version`;
    return { id: r.id, name, role, sv: r.session_version };
  };
  const yonetici = await kisi("Asil E2E", "e2e-onay-yonetici@ornek.test", "admin");
  const mudur = await kisi("Wanjiru", "e2e-onay-mudur@ornek.test", "manager");
  const personel = await kisi("Otieno", "e2e-onay-personel@ornek.test", "staff");
  const personel2 = await kisi("Kamau", "e2e-onay-personel2@ornek.test", "staff");
  const adlar = ["Duvet Cover Beige", "Duvet Cover Grey", "Pillow Case White", "Bath Towel Blue", "Cushion Cover Rust", "Table Runner Linen"];
  const satirlar = Array.from({ length: 40 }, (_, i) => ({
    branch_id: SUBE,
    ad: `${adlar[i % adlar.length]} ${i + 1}`,
    barkod: barkodOf(i + 1),
    kategori_yolu: "Bedroom > Bed Linen",
    satis_birimi: "adet",
    fiyat: 1_990_00 + i,
    alis_maliyeti: MALIYET[i + 1] ?? null,
  }));
  const ids = await sql<{ id: number; barkod: string }[]>`INSERT INTO perakende_urunler ${sql(satirlar)} RETURNING id, barkod`;
  return { yonetici, mudur, personel, personel2, urun: new Map(ids.map((x) => [x.barkod, x.id])) };
}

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

const TELEFON = (w: number, h: number) => ({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "en-GB" });
const BILGISAYAR = { viewport: { width: 1280, height: 900 }, locale: "en-GB" };

async function oturumlu(
  tarayici: Tarayici,
  imzala: (k: Kisi) => Promise<string>,
  cerez: string,
  k: Kisi,
  o: Record<string, unknown>,
  /** Şubesiz yöneticinin şube seçimi (çerezin adı ve şube) */
  sube?: { cerez: string; id: string },
): Promise<{ baglam: Baglam; sayfa: Sayfa }> {
  const baglam = await tarayici.newContext(o);
  const guvenli = cerez.startsWith("__Host-");
  await baglam.addCookies([
    { name: cerez, value: await imzala(k), url: guvenli ? BASE.replace(/^http:/, "https:") : BASE, httpOnly: true, secure: guvenli, sameSite: "Lax" },
    ...(sube ? [{ name: sube.cerez, value: sube.id, url: BASE, sameSite: "Lax" }] : []),
  ]);
  const sayfa = await baglam.newPage();
  sayfa.on("pageerror", (e) => hatalar.push(`sayfa hatası (${k.name}): ${e.message}`));
  return { baglam, sayfa };
}

/** Okuyucu gibi: karakterler ve Enter; satır çizilene kadar */
async function okut(sayfa: Sayfa, kod: string): Promise<void> {
  const once = await sayfa.evaluate(() => window.__sayimCizim?.length ?? 0);
  await sayfa.keyboard.type(kod, { delay: 5 });
  await sayfa.keyboard.press("Enter");
  await sayfa.waitForFunction((n) => (window.__sayimCizim?.length ?? 0) > n, once, { timeout: 10_000 });
}

async function bekleyen(sayfa: Sayfa): Promise<number> {
  return sayfa.evaluate(() => Number(document.querySelector("[data-kuyruk]")?.getAttribute("data-bekleyen") ?? -1));
}

/** Yatay taşma yok; ana içerikteki ve açık penceredeki görünür hedefler en az 44 px (dokunmatikte) */
async function duzen(sayfa: Sayfa, ad: string, dokunmatik = true): Promise<void> {
  const d = await sayfa.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  denetle(d.sw <= d.cw, `${ad}: yatay taşma yok (${d.sw} / ${d.cw} px)`);
  if (!dokunmatik) return;
  const kucuk: string[] = [];
  // Açık pencere varken arkası etkisizdir (modal): yalnız pencere ölçülür, açılış hareketi bitince
  const pencere = await sayfa.evaluate(() => !!document.querySelector("dialog[open]"));
  if (pencere) {
    // Telefonda pencere alttan kayarak gelir: yeri iki ölçümde aynı kalana kadar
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
  const alan = pencere ? ["dialog[open]"] : ["[data-sayim-ekrani]", "[data-sayim-durumu]", "[data-sayim-listesi]"];
  // Kutunun ve seçeneğin dokunma alanı etiketidir
  const hedef = alan.flatMap((a) => [`${a} button`, `${a} a`, `${a} input:not([type=hidden]):not([type=radio]):not([type=checkbox])`, `${a} label:has(input[type=radio], input[type=checkbox])`]).join(", ");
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

/** "Onaylamadan önce bakın" bölümünün işaretsiz kutularını işaretler (docs/MAGAZA-STOK.md) */
async function bakildi(sayfa: Sayfa): Promise<void> {
  await sayfa.evaluate(() => document.querySelectorAll<HTMLInputElement>("[data-onay-isareti]:not(:checked)").forEach((x) => x.click()));
}

/** Bölüm kutusundan çık: okuyucunun tuşları sayım ekranına gitsin */
async function birak(sayfa: Sayfa): Promise<void> {
  await sayfa.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

const metinOf = (sayfa: Sayfa, s: string) => sayfa.evaluate((x) => document.querySelector(x)?.textContent ?? "", s);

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

  // Oturum imzası ve şubenin kasa anahtarı: sunucuyla aynı (rastgele, yazdırılmaz) anahtarlar
  const AUTH_SECRET = randomBytes(36).toString("base64url");
  const KASA_ANAHTARI = randomBytes(32).toString("base64url");
  Object.assign(process.env, { AUTH_SECRET, NODE_ENV: "production", ...yalnizBuAdres(DB_URL) });
  const req = createRequire(join(root, "scripts/x.js"));
  const sOnly = req.resolve("server-only");
  req.cache[sOnly] = { id: sOnly, filename: sOnly, loaded: true, exports: {} } as unknown as NodeJS.Module;
  const session = (await import("../src/server/auth/session")) as typeof import("../src/server/auth/session");
  const { signedHeaders } = await import("../src/lib/karaoke/signature");
  const { ASILPOS_GROUP } = await import("../src/lib/branch-settings/groups");
  const { BRANCH_COOKIE } = await import("../src/lib/branches");
  const { degerYaz } = await import("../src/lib/perakende/sayim-onay-metin");
  const KES = { currency: "KES", yerel: "en-KE" };
  const imzala = (k: Kisi) => session.signSession({ sub: String(k.id), name: k.name, role: k.role, sv: k.sv });

  const sql = postgres(DB_URL, { max: 2, onnotice: () => {} });
  const env = { ...yalnizBuAdres(DB_URL), AUTH_SECRET, ADMIN_2FA_OPTIONAL: "1" };
  let sunucu: ChildProcess | null = null;
  const tarayici = await pw.chromium.launch();

  /** Kasanın imzalı isteği (KP-46b): testlerin imza yardımcısıyla */
  const kasa = async (yol: string, govde?: unknown, sorgu?: Record<string, string>) => {
    const u = new URL(`${BASE}${yol}`);
    for (const [k, v] of Object.entries(sorgu ?? {})) u.searchParams.set(k, v);
    const metin = govde === undefined ? "" : JSON.stringify(govde);
    const yontem = govde === undefined ? "GET" : "POST";
    const h = signedHeaders(KASA_ANAHTARI, yontem, u, metin, Date.now());
    const r = await fetch(u, { method: yontem, headers: { ...h, ...(yontem === "POST" ? { "content-type": "application/json" } : {}) }, ...(yontem === "POST" ? { body: metin } : {}) });
    return { durum: r.status, govde: (await r.json().catch(() => null)) as Record<string, unknown> | null };
  };
  const belgeOku = async (id: number) => (await sql<{ durum: string; surum: number }[]>`SELECT durum, surum FROM magaza_stok_belgeleri WHERE id = ${id}`)[0];
  /** Kasa sonucu: satırlar veritabanındaki sayılandan, beklenen verilen */
  const kasaSonucu = async (belge: number, beklenen: Map<number, number>, sayilmayanlar: [number, number][], kasadaYok: number[] = []) => {
    await kasa("/api/panel/pos/stok/belgeler", undefined, { sube: SUBE, kasa: KASA, v: "1" });
    const b = await belgeOku(belge);
    const satir = await sql<{ urun_id: number; sayilan: number }[]>`
      SELECT urun_id, sum(adet)::int AS sayilan FROM magaza_stok_okutmalari WHERE belge_id = ${belge} AND urun_id IS NOT NULL GROUP BY urun_id HAVING sum(adet) > 0`;
    const satirlar = satir.map((x) => [x.urun_id, beklenen.get(x.urun_id) ?? x.sayilan, x.sayilan - (beklenen.get(x.urun_id) ?? x.sayilan), 0]);
    return kasa("/api/panel/pos/stok/belge/sonuc", { v: 1, sube: SUBE, kasa: KASA, anahtar: randomUUID(), belge, surum: b.surum, egitim: false, satirlar, sayilmayanlar, kasadaYok, disarida: 0 });
  };

  try {
    console.log("Veri: şube, üç kişi, 40 ürün, kasanın anahtarı");
    const { yonetici, mudur, personel, personel2, urun } = await hazirla(sql);
    const { putBranchSetting } = await import("../src/server/branch-settings");
    const db = (await import("../src/server/db")).getDb();
    await db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, SUBE, { secret: KASA_ANAHTARI }, "e2e"));
    sunucu = sunucuyuAc(env);
    await bekle(async () => (await fetch(`${BASE}/giris`, { redirect: "manual" })).status < 500, 60_000, "sunucu açılmadı");
    console.log(`Sunucu ${BASE}, Chromium ${tarayici.version()}`);
    const id = (i: number) => urun.get(barkodOf(i))!;

    // 1. Personel sayım açar ve okutur; ikinci telefon aynı rafta aynı ürünü okutur, gönderimin ortasında bağlantısı kopar
    console.log("1. Okutma: iki telefon");
    const p = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, personel, TELEFON(320, 640));
    await p.sayfa.goto(`${BASE}${SAYIM_YOLU}`, { waitUntil: "networkidle" });
    await p.sayfa.getByRole("link", { name: "Start a count" }).first().click();
    await p.sayfa.waitForURL(/\/panel\/magaza\/sayim\/yeni$/);
    await p.sayfa.click("[data-kapsam-secenegi='tam'] input");
    await p.sayfa.getByRole("button", { name: "Start count" }).click();
    await p.sayfa.waitForURL(/\/panel\/magaza\/sayim\/\d+$/, { timeout: 20_000 });
    const belge = Number(/(\d+)$/.exec(p.sayfa.url())![1]);
    await p.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
    await p.sayfa.fill("[data-sayim-ekrani] input[data-bolum]", "Shelf 1");
    await birak(p.sayfa);
    for (const kod of [barkodOf(1), barkodOf(2), barkodOf(3), ean13("400000000123")]) await okut(p.sayfa, kod);
    await bekle(async () => (await bekleyen(p.sayfa)) === 0, 15_000, "personelin kuyruğu").catch(() => {});

    const k = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, personel2, TELEFON(390, 844));
    await k.sayfa.goto(`${BASE}${SAYIM_YOLU}/${belge}`, { waitUntil: "networkidle" });
    await k.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
    await k.sayfa.fill("[data-sayim-ekrani] input[data-bolum]", " shelf  1 ");
    await birak(k.sayfa);
    await okut(k.sayfa, barkodOf(1));
    await bekle(async () => (await bekleyen(k.sayfa)) === 0, 15_000, "Kamau'nun ilk okutması").catch(() => {});
    // Bağlantı kesik: iki okutma ve bir adet düzeltmesi kuyrukta; bağlantı gelince ilk gönderim geçer, sonrası kopar
    await k.baglam.setOffline(true);
    await okut(k.sayfa, barkodOf(4));
    await okut(k.sayfa, barkodOf(5));
    await k.sayfa.getByRole("button", { name: "Change quantity" }).first().click();
    await k.sayfa.waitForSelector("[data-sayim-ekrani] form input[inputmode='numeric']");
    await k.sayfa.fill("[data-sayim-ekrani] form input[inputmode='numeric']", "3");
    await k.sayfa.keyboard.press("Enter");
    await okut(k.sayfa, barkodOf(6));
    await bekle(async () => (await bekleyen(k.sayfa)) === 4, 10_000, "Kamau'nun kuyruğu").catch(() => {});
    let gecti = 0;
    await k.sayfa.route(OLAY_UCU, (r) => {
      if (gecti++ === 0) void r.continue();
      else void r.abort();
    });
    await k.baglam.setOffline(false);
    await k.sayfa.evaluate(() => window.dispatchEvent(new Event("online")));
    await bekle(async () => gecti >= 2, 15_000, "Kamau'nun ilk gönderimi").catch(() => {});
    const kuyrukta = (await sql<{ kuyrukta: number | null }[]>`SELECT kuyrukta FROM magaza_stok_cihazlari WHERE belge_id = ${belge} AND kisi_id = ${personel2.id}`)[0]?.kuyrukta;
    denetle(kuyrukta != null && kuyrukta > 0, `Kamau'nun telefonu gönderimde kuyruğunu bildirdi (kuyrukta ${kuyrukta}); telefonda ${await bekleyen(k.sayfa)} bekliyor`);
    await duzen(p.sayfa, "Sayım ekranı (Bitir ile) 320 px");
    await ingilizce(p.sayfa, "Sayım ekranı");
    await ekran(p.sayfa, "onay-sayim-ekrani-320");
    if (EKRAN) {
      // Playwright'ın tam sayfa görüntüsü telefonun dokunmatik öykünmesini (pointer: coarse) sayfa yenilenene kadar düşürür:
      // pencerenin 44 px denetimi yanlış ölçmesin
      await p.sayfa.reload({ waitUntil: "networkidle" });
      await p.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
    }

    // Kasada da okutulur (KP-55'in imzalı ucu): kişi kasiyerin adıyla görünür, Türkçe "Kasa" yer tutucusu değil
    const kasaOlayi = await kasa("/api/panel/pos/stok/belge/olaylar", {
      v: 1,
      sube: SUBE,
      kasa: KASA,
      belge,
      gonderim: new Date().toISOString(),
      olaylar: [{ id: randomUUID(), perakendeId: null, barkod: barkodOf(30), adet: 1, geriAlinan: null, bolum: null, kisi: "Mary Wambui", zaman: new Date().toISOString() }],
    });
    denetle(kasaOlayi.durum === 200 && kasaOlayi.govde?.yazilan === 1, `kasanın okutması yazıldı (${kasaOlayi.durum} ${JSON.stringify(kasaOlayi.govde)})`);

    // 2. Bitir: uyarı adıyla, engellemez
    console.log("2. Bitir (personel, 320 px)");
    await p.sayfa.click("[data-sayim-eylemleri-ekran] [data-sayim-bitir]");
    await p.sayfa.waitForSelector("[data-bitir-cihazlar]", { timeout: 15_000 });
    const uyari = await metinOf(p.sayfa, "[data-geride-kalan]");
    denetle(/Kamau \(.+ · [0-9A-Z-]{4}\) may still be scanning/.test(uyari) && /haven't been sent/.test(uyari), `Bitir uyarısı kişi ve cihaz adıyla: "${uyari.slice(0, 120)}"`);
    denetle(/Mary Wambui \(Till\) may still be scanning/.test(uyari) && !/Kasa/.test(uyari), `Bitir uyarısı kasada okutanı kasiyerin adıyla söyler: "${uyari.slice(0, 200)}"`);
    const cihazlar = await p.sayfa.evaluate(() => [...document.querySelectorAll("[data-cihaz-satiri]")].map((x) => x.textContent ?? ""));
    denetle(
      cihazlar.length === 3 &&
        cihazlar.some((x) => /Otieno/.test(x) && /this device/.test(x)) &&
        cihazlar.some((x) => /Kamau/.test(x) && /waiting on the phone/.test(x)) &&
        cihazlar.some((x) => /^Mary Wambui · Till/.test(x)) &&
        !cihazlar.some((x) => /Kasa/.test(x)),
      `cihaz listesi: ${JSON.stringify(cihazlar)}`,
    );
    const cevrimdisi = await metinOf(p.sayfa, "[data-cevrimdisi-notu]");
    denetle(/offline phone/.test(cevrimdisi), `pencere çevrimdışı telefonun okutmalarının görünmediğini söyler ("${cevrimdisi}")`);
    await duzen(p.sayfa, "Bitir penceresi 320 px");
    await ingilizce(p.sayfa, "Bitir penceresi");
    await ekran(p.sayfa, "onay-bitir-320");
    await p.sayfa.click("[data-bitir-onay]");
    await p.sayfa.waitForSelector("[data-sayim-durumu='kasada']", { timeout: 20_000 });
    const durumMetni = await metinOf(p.sayfa, "[data-durum-metni]");
    const kutu = await p.sayfa.evaluate(() => !!document.querySelector("[data-sayim-ekrani]"));
    denetle(durumMetni === "The count is finished, a manager will approve it" && !kutu, `bitince okutma kutusu kapandı, sayan "${durumMetni}" görür`);
    denetle((await belgeOku(belge)).durum === "kasada", "belge kasada");
    await duzen(p.sayfa, "Durum (sayan) 320 px");
    await ingilizce(p.sayfa, "Durum (sayan)");
    await ekran(p.sayfa, "onay-durum-sayan-320");

    // 3. Kamau'nun kuyruğu geç gelen gider; kasa sonucu gönderir
    console.log("3. Geç gelen okutmalar ve kasanın sonucu (imzalı uç)");
    const surumOnce = (await belgeOku(belge)).surum;
    await k.sayfa.unroute(OLAY_UCU);
    await k.sayfa.evaluate(() => window.dispatchEvent(new Event("online")));
    // Kuyruğun sonuncusu (altıncı ürün) gelene kadar: kasa sonucu son sürümle gönderilsin
    await bekle(async () => Number((await sql<{ n: string }[]>`SELECT count(*) AS n FROM magaza_stok_okutmalari WHERE belge_id = ${belge} AND gec AND barkod = ${barkodOf(6)}`)[0].n) > 0, 45_000, "geç gelen okutmalar").catch(() => {});
    await new Promise((r) => setTimeout(r, 1_000));
    const gec = Number((await sql<{ n: string }[]>`SELECT count(*) AS n FROM magaza_stok_okutmalari WHERE belge_id = ${belge} AND gec`)[0].n);
    denetle(gec > 0, `Kamau'nun kuyruğu bitişten sonra geç gelen olarak yazıldı (${gec})`);
    await bekle(async () => (await k.sayfa.evaluate(() => !!document.querySelector("[data-sayim-durumu]"))) === true, 20_000, "Kamau'nun ekranı duruma döndü").catch(() => {});
    const b2 = await belgeOku(belge);
    denetle(b2.durum === "kasada" && b2.surum > surumOnce, `geç gelen okutma yazıldı, sayım yeni sürümle kasada (${surumOnce} → ${b2.surum})`);
    denetle(await k.sayfa.evaluate(() => !document.querySelector("[data-sayim-ekrani]")), "ikinci telefonun okutma kutusu da kapandı");
    const beklenen = new Map([
      [id(1), KOR.b1],
      [id(2), KOR.b2],
    ]);
    const sonuc = await kasaSonucu(belge, beklenen, [[id(20), KOR.sayilmayan], [id(21), 2]], [id(3)]);
    denetle(sonuc.durum === 200 && sonuc.govde?.ok === true, `kasa sonucu kabul (${sonuc.durum} ${JSON.stringify(sonuc.govde)})`);
    denetle((await belgeOku(belge)).durum === "incelemede", "belge incelemede");

    // 4. Müdür fark listesi (1280 px ve 320 px)
    console.log("4. Fark listesi (müdür)");
    const m = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, mudur, BILGISAYAR);
    await m.sayfa.goto(`${BASE}${SAYIM_YOLU}/${belge}`, { waitUntil: "networkidle" });
    await m.sayfa.waitForSelector("[data-fark-tablosu]");
    const ozet = await m.sayfa.evaluate(() => Object.fromEntries([...document.querySelectorAll("[data-ozet]")].map((x) => [x.getAttribute("data-ozet"), x.querySelector("dd")?.textContent ?? ""])));
    denetle(ozet["fark-olan"] !== undefined && Number(ozet.eksik.replace(/\D/g, "")) > 0, `özet: ${JSON.stringify(ozet)}`);
    const sayi = async (s: string) => m.sayfa.evaluate((x) => document.querySelector(`[data-suzgec="${x}"]`)?.textContent ?? "", s);
    denetle(/May be counted twice\s*1/.test(await sayi("iki_kez")) && /Not counted\s*2/.test(await sayi("sayilmayan")) && /Unknown barcodes\s*1/.test(await sayi("bilinmeyen")), `süzgeçlerin sayıları (${await sayi("iki_kez")}; ${await sayi("sayilmayan")}; ${await sayi("bilinmeyen")})`);
    await m.sayfa.click("[data-suzgec='iki_kez']");
    await m.sayfa.waitForURL(/suzgec=iki_kez/);
    await m.sayfa.waitForSelector("[data-fark-tablosu]");
    const iki = await m.sayfa.evaluate(() => [...document.querySelectorAll("[data-fark-tablosu] [data-fark-satiri]")].map((x) => x.getAttribute("data-fark-satiri")));
    denetle(iki.length === 1 && iki[0] === String(id(1)), `"iki kez sayılmış olabilir": aynı rafı iki telefon saydı (${JSON.stringify(iki)})`);
    await m.sayfa.click("[data-suzgec='sayilmayan']");
    await m.sayfa.waitForURL(/suzgec=sayilmayan/);
    const say = await m.sayfa.evaluate(() => document.querySelectorAll("[data-fark-tablosu] [data-fark-satiri]").length);
    denetle(say === 2, `sayılmayanlar 2 (${say})`);
    await m.sayfa.fill("[data-fark-arama] input[name='ara']", "Pillow");
    await m.sayfa.keyboard.press("Enter");
    await m.sayfa.waitForURL(/ara=Pillow/);
    const ara = await m.sayfa.evaluate(() => [...document.querySelectorAll("[data-fark-tablosu] [data-fark-satiri]")].map((x) => x.textContent ?? ""));
    denetle(ara.length === 1 && /Pillow Case White 21/.test(ara[0]), `arama süzgeçle birlikte (${ara.length})`);
    await m.sayfa.goto(`${BASE}${SAYIM_YOLU}/${belge}`, { waitUntil: "networkidle" });
    await duzen(m.sayfa, "Fark listesi 1280 px", false);
    await ingilizce(m.sayfa, "Fark listesi");
    await ekran(m.sayfa, "onay-fark-1280");
    const mt = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, mudur, TELEFON(320, 640));
    await mt.sayfa.goto(`${BASE}${SAYIM_YOLU}/${belge}`, { waitUntil: "networkidle" });
    await mt.sayfa.waitForSelector("[data-fark-kartlari]");
    await duzen(mt.sayfa, "Fark listesi ve onay 320 px");
    await ingilizce(mt.sayfa, "Fark listesi (telefon)");
    await ekran(mt.sayfa, "onay-fark-320");

    // 9. Farkın para değeri (KP-24b): yönetici görür, müdür görmez
    console.log("9. Farkın değeri: yönetici görür (KES), müdür görmez");
    const farkOf = async (i: number) => (await sql<{ fark: number | null }[]>`SELECT fark FROM magaza_stok_belge_satirlari WHERE belge_id = ${belge} AND urun_id = ${id(i)}`)[0]?.fark ?? null;
    const fark1 = (await farkOf(1)) ?? 0;
    const eksikDeger = -fark1 * MALIYET[1];
    const sifirDeger = KOR.sayilmayan * MALIYET[20];
    const tutarlar = [degerYaz(eksikDeger, KES), degerYaz(-eksikDeger, KES, true), degerYaz(sifirDeger, KES)];
    denetle(fark1 < 0 && (await farkOf(2))! < 0, `1. ürün (maliyetli) ve 2. ürün (maliyetsiz) eksik (${fark1}, ${await farkOf(2)})`);
    const y = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, yonetici, BILGISAYAR, { cerez: BRANCH_COOKIE, id: SUBE });
    await y.sayfa.goto(`${BASE}${SAYIM_YOLU}/${belge}`, { waitUntil: "networkidle" });
    await y.sayfa.waitForSelector("[data-fark-degeri]", { timeout: 20_000 });
    const yOzet = await y.sayfa.evaluate(() => Object.fromEntries([...document.querySelectorAll("[data-fark-degeri] [data-ozet]")].map((x) => [x.getAttribute("data-ozet"), x.querySelector("dd")?.textContent ?? ""])));
    denetle(
      yOzet["eksik-deger"] === degerYaz(eksikDeger, KES) && yOzet["fazla-deger"] === degerYaz(0, KES) && yOzet["net-deger"] === degerYaz(-eksikDeger, KES, true),
      `yöneticinin özeti: ${JSON.stringify(yOzet)}`,
    );
    const yNot = await metinOf(y.sayfa, "[data-fark-degeri]");
    denetle(/today's purchase cost/.test(yNot) && yNot.includes(`1 product (${Math.abs((await farkOf(2))!).toLocaleString("en-KE")} units) has no purchase cost`), `not ve maliyetsiz ürün ("${yNot.slice(-140)}")`);
    const yTablo = await y.sayfa.evaluate(
      (ids) => ({
        sutun: [...document.querySelectorAll("[data-fark-tablosu] th")].map((x) => x.textContent ?? ""),
        bir: document.querySelector(`[data-fark-tablosu] [data-fark-satiri="${ids[0]}"] [data-satir-degeri]`)?.textContent ?? "",
        iki: document.querySelector(`[data-fark-tablosu] [data-fark-satiri="${ids[1]}"] [data-satir-degeri]`)?.textContent ?? "",
      }),
      [id(1), id(2)],
    );
    denetle(yTablo.sutun.includes("Value") && yTablo.bir === degerYaz(-eksikDeger, KES, true) && yTablo.iki === "No cost", `tablonun değer sütunu: ${JSON.stringify(yTablo)}`);
    await duzen(y.sayfa, "Farkın değeri (yönetici) 1280 px", false);
    await ingilizce(y.sayfa, "Farkın değeri (yönetici)");
    await ekran(y.sayfa, "onay-deger-1280");
    // Onay penceresi: Değiştirme'de sıfırlanacak değeri yok, maliyetsiz 1; Sıfırla'da sıfırlanacakların değeri, maliyetsiz 2
    const pencereDegeri = async (karar: "degistirme" | "sifirla") => {
      await y.sayfa.click(`[data-karar='${karar}']`);
      await bakildi(y.sayfa);
      await y.sayfa.click("[data-onayla]");
      await y.sayfa.waitForSelector("[data-onay-degeri]");
      const r = await y.sayfa.evaluate(() => ({
        metin: document.querySelector("[data-onay-degeri]")?.textContent ?? "",
        sifir: document.querySelector("[data-sifirlanacak-deger]")?.textContent ?? null,
        dahil: document.querySelector("[data-sifirlama-dahil-net]")?.textContent ?? null,
        maliyetsiz: document.querySelector("[data-pencere-maliyetsiz]")?.getAttribute("data-pencere-maliyetsiz") ?? null,
      }));
      await duzen(y.sayfa, `Onay penceresi (yönetici, ${karar}) 1280 px`, false);
      await ingilizce(y.sayfa, `Onay penceresi (yönetici, ${karar})`);
      await y.sayfa.getByRole("button", { name: "Not now" }).click();
      await y.sayfa.waitForFunction(() => !document.querySelector("dialog[open]"));
      return r;
    };
    const pd = await pencereDegeri("degistirme");
    denetle(pd.metin.includes(degerYaz(-eksikDeger, KES, true)) && pd.sifir === null && pd.dahil === null && pd.maliyetsiz === "1", `pencere (Keep): ${JSON.stringify(pd)}`);
    const ps = await pencereDegeri("sifirla");
    denetle(
      ps.sifir?.includes(degerYaz(sifirDeger, KES)) === true && ps.dahil?.includes(degerYaz(-eksikDeger - sifirDeger, KES, true)) === true && ps.maliyetsiz === "2",
      `pencere (Set to zero; sıfırlama dahil net): ${JSON.stringify(ps)}`,
    );
    await ekran(y.sayfa, "onay-deger-pencere-1280");
    for (const [w, h, ad] of [
      [768, 1024, "768"],
      [320, 640, "320"],
    ] as const) {
      const yt = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, yonetici, w === 320 ? TELEFON(w, h) : { viewport: { width: w, height: h }, locale: "en-GB" }, { cerez: BRANCH_COOKIE, id: SUBE });
      await yt.sayfa.goto(`${BASE}${SAYIM_YOLU}/${belge}`, { waitUntil: "networkidle" });
      await yt.sayfa.waitForSelector("[data-fark-degeri]", { timeout: 20_000 });
      if (w === 320) {
        const kart = await metinOf(yt.sayfa, `[data-fark-kartlari] [data-fark-satiri="${id(1)}"] [data-satir-degeri]`);
        denetle(kart.includes(degerYaz(-eksikDeger, KES, true)), `kartta satırın değeri ("${kart}")`);
      }
      await duzen(yt.sayfa, `Farkın değeri (yönetici) ${ad} px`, w === 320);
      await ekran(yt.sayfa, `onay-deger-${ad}`);
      await yt.baglam.close();
    }
    // Müdür: sayfa, RSC yükü ve pencere değer ve maliyet taşımaz
    const mudurYanitlari = await m.sayfa.evaluate(
      async ({ yol }) =>
        Promise.all(
          ([{}, { RSC: "1" }] as Record<string, string>[]).map(async (h) => {
            const r = await fetch(yol, { headers: h, cache: "no-store" });
            return { u: `${yol}${h.RSC ? " (RSC)" : ""}`, durum: r.status, metin: await r.text() };
          }),
        ),
      { yol: `${SAYIM_YOLU}/${belge}` },
    );
    for (const x of mudurYanitlari) {
      const iz = [...tutarlar.filter((t) => x.metin.includes(t)), ...["data-fark-degeri", "data-satir-degeri", "alisMaliyeti", "alis_maliyeti", '"deger"', "purchase cost"].filter((t) => x.metin.includes(t))];
      denetle(x.durum === 200 && iz.length === 0, `müdür · ${x.u}: ${x.metin.length} bayt; değer ve maliyet yok${iz.length ? ` (SIZAN: ${iz.join(", ")})` : ""}`);
    }
    const yRsc = await y.sayfa.evaluate(async (yol) => (await fetch(yol, { headers: { RSC: "1" }, cache: "no-store" })).text(), `${SAYIM_YOLU}/${belge}`);
    denetle(yRsc.includes('"deger"') && tutarlar.slice(0, 2).every((t) => yRsc.includes(t)), "yöneticinin RSC yükü değeri taşır (denetim boş değil)");
    await m.sayfa.reload({ waitUntil: "networkidle" });
    await m.sayfa.waitForSelector("[data-fark-tablosu]");
    denetle(await m.sayfa.evaluate(() => !document.querySelector("[data-fark-degeri]") && ![...document.querySelectorAll("[data-fark-tablosu] th")].some((x) => x.textContent === "Value")), "müdürün ekranında değer özeti ve sütunu yok");

    // 5. Onay: seçimsiz kapalı; Sıfırla ile onay; kasa uyguladı
    console.log("5. Onay (Sıfırla) ve kasanın uygulaması");
    const kapali = await m.sayfa.evaluate(() => (document.querySelector("[data-onayla]") as HTMLButtonElement | null)?.disabled ?? null);
    denetle(kapali === true, "seçim yapılmadan Onayla kapalı");
    await m.sayfa.click("[data-karar='sifirla']");
    const noktalar = await m.sayfa.evaluate(() => [...document.querySelectorAll("[data-onay-isareti]")].map((x) => x.getAttribute("data-onay-isareti")));
    denetle(noktalar.includes("bilinmeyen") && noktalar.includes("sifirla") && (await m.sayfa.evaluate(() => (document.querySelector("[data-onayla]") as HTMLButtonElement).disabled)), `bakılacaklar işaretlenmeden Onayla kapalı (${noktalar.join(", ")})`);
    await bakildi(m.sayfa);
    const acik = await m.sayfa.evaluate(() => (document.querySelector("[data-onayla]") as HTMLButtonElement | null)?.disabled ?? null);
    denetle(acik === false, "Sıfırla seçilip bakılacaklar işaretlenince Onayla açık");
    await m.sayfa.click("[data-onayla]");
    await m.sayfa.waitForSelector("[data-onay-penceresi]");
    const pencere = await metinOf(m.sayfa, "dialog[open]");
    denetle(/can't be undone/i.test(pencere) && /set to zero/i.test(pencere), `onay penceresi geri alınmaz der ve özeti gösterir ("${pencere.slice(0, 160)}")`);
    denetle(!/purchase cost|KES/.test(pencere) && (await m.sayfa.evaluate(() => !document.querySelector("[data-onay-degeri]"))), "müdürün onay penceresinde değer yok");
    await ingilizce(m.sayfa, "Onay penceresi");
    await ekran(m.sayfa, "onay-pencere-1280");
    await m.sayfa.click("[data-onay-onay]");
    await m.sayfa.waitForSelector("[data-sayim-durumu='onaylandi']", { timeout: 20_000 });
    denetle((await metinOf(m.sayfa, "[data-durum-metni]")) === "Approved, on its way to the till", "durum: onaylandı, kasaya gidiyor");
    const onayli = await belgeOku(belge);
    const uyg = await kasa("/api/panel/pos/stok/belge/uygulandi", { v: 1, sube: SUBE, kasa: KASA, anahtar: randomUUID(), belge, surum: onayli.surum, egitim: false, an: new Date().toISOString(), uygulanan: [[id(1), 2]], uygulanmayan: [[id(2), "urun_yok"]] });
    denetle(uyg.durum === 200, `kasa uyguladı (${uyg.durum} ${JSON.stringify(uyg.govde)})`);
    await m.sayfa.reload({ waitUntil: "networkidle" });
    await m.sayfa.waitForSelector("[data-sayim-durumu='uygulandi']");
    const kart = await metinOf(m.sayfa, "[data-durum-karti]");
    const geriCek = await m.sayfa.evaluate(() => !!document.querySelector("[data-eylem='geri_cek']"));
    denetle(/Applied at the till/.test(kart) && /didn't apply 1 line/.test(kart) && /can't be withdrawn/.test(kart) && !geriCek, `uygulandı: uygulanmayan satır ve "geri çekilemez", Geri çek yok ("${kart.slice(0, 140)}")`);
    await ekran(m.sayfa, "onay-uygulandi-1280");
    // Uygulanmış sayımda yönetici değeri bugünkü alış maliyetiyle görür
    await y.sayfa.reload({ waitUntil: "networkidle" });
    await y.sayfa.waitForSelector("[data-sayim-durumu='uygulandi']");
    denetle((await metinOf(y.sayfa, "[data-ozet='net-deger'] dd")) === degerYaz(-eksikDeger, KES, true), "uygulanmış sayımda yönetici değeri görür");

    // 7. Kör sayım (uygulanmış sayım, kasanın sayıları veritabanında)
    console.log("7. Kör sayım: personelin sayfaları ve uçları kasanın sayılarını taşımaz");
    const yasak = [KOR.b1, KOR.b2, KOR.sayilmayan, KOR.b1 - 2, KOR.b2 - 1];
    const yanitlar = async (s: Sayfa, b: number) =>
      s.evaluate(
        async ({ sube, belge, yol }) => {
          const istekler: [string, Record<string, string>][] = [
            [`${yol}/${belge}`, {}],
            [`${yol}/${belge}`, { RSC: "1" }],
            [`${yol}/${belge}?suzgec=fark`, { RSC: "1" }],
            [yol, {}],
            [yol, { RSC: "1" }],
            [`/api/magaza/sayim/belge?sube=${sube}&belge=${belge}&cihaz=x`, {}],
          ];
          return Promise.all(
            istekler.map(async ([u, h]) => {
              const r = await fetch(u, { headers: h, cache: "no-store" });
              return { u: `${u}${h.RSC ? " (RSC)" : ""}`, durum: r.status, metin: await r.text() };
            }),
          );
        },
        { sube: SUBE, belge: b, yol: SAYIM_YOLU },
      );
    for (const y of await yanitlar(p.sayfa, belge)) {
      const sizan = yasak.filter((n) => new RegExp(`(?<![0-9])${n}(?![0-9])`).test(y.metin) || y.metin.includes(n.toLocaleString("en-GB")));
      const anahtar = /"(beklenen|fark|bakiye|sayilmadi|egitim|kasaDurumu|deger|alisMaliyeti)"\s*:/.test(y.metin);
      denetle(y.durum === 200 && !sizan.length && !anahtar, `personel · ${y.u}: ${y.durum}, ${y.metin.length} bayt; kasanın sayıları ve beklenen yok${sizan.length ? ` (SIZAN: ${sizan.join(", ")})` : ""}`);
    }
    const mudurSayfasi = (await yanitlar(m.sayfa, belge))[0].metin;
    denetle(mudurSayfasi.includes(KOR.b1.toLocaleString("en-GB")), "müdürün sayfası kasanın sayılarını gösterir (denetim boş değil)");

    // 6. Geri çekme: yeni sayım, Bitir (müdür), kasa sonucu, onay (sayılmayan yok: seçim sorulmaz), Geri çek (hazır neden)
    console.log("6. Geri çekme ve iptal");
    await mt.sayfa.goto(`${BASE}${SAYIM_YOLU}/yeni`, { waitUntil: "networkidle" });
    await mt.sayfa.click("[data-kapsam-secenegi='tam'] input");
    await mt.sayfa.getByRole("button", { name: "Start count" }).click();
    await mt.sayfa.waitForURL(/\/panel\/magaza\/sayim\/\d+$/, { timeout: 20_000 });
    const belge2 = Number(/(\d+)$/.exec(mt.sayfa.url())![1]);
    await mt.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
    // Yavaş ağda son okutma yoldayken Bitir: pencere gönderimi bekler, cihazları okutma varınca okur
    await mt.sayfa.route(OLAY_UCU, (r) => void setTimeout(() => void r.continue(), 1500));
    await okut(mt.sayfa, barkodOf(10));
    await mt.sayfa.click("[data-sayim-eylemleri-ekran] [data-sayim-bitir]");
    const varan = async () => (await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM magaza_stok_okutmalari WHERE belge_id = ${belge2}`)[0].n;
    denetle((await varan()) === 0, "Bitir'e son okutma yoldayken dokunuldu");
    await bekle(async () => (await varan()) === 1, 15_000, "müdürün okutması veritabanında");
    await mt.sayfa.waitForSelector("[data-bitir-cihazlar]");
    denetle(true, "Bitir penceresi son okutmayı bekleyip telefonu gösterir");
    await mt.sayfa.unroute(OLAY_UCU);
    await mt.sayfa.click("[data-bitir-onay]");
    await mt.sayfa.waitForSelector("[data-sayim-durumu='kasada']", { timeout: 20_000 });
    denetle((await metinOf(mt.sayfa, "[data-durum-metni]")) === "The till is working out the difference", "yetkili kasadaki sayımı kasanın diliyle görür");
    await kasaSonucu(belge2, new Map([[id(10), 4]]), []);
    await mt.sayfa.reload({ waitUntil: "networkidle" });
    await mt.sayfa.waitForSelector("[data-onayla]");
    const secimYok = await mt.sayfa.evaluate(() => ({ radyo: document.querySelectorAll("[data-karar]").length, kapali: (document.querySelector("[data-onayla]") as HTMLButtonElement).disabled }));
    denetle(secimYok.radyo === 0 && !secimYok.kapali, "sayılmayan yokken seçim sorulmaz, Onayla açık");
    await mt.sayfa.click("[data-onayla]");
    await mt.sayfa.waitForSelector("[data-onay-penceresi]");
    await mt.sayfa.click("[data-onay-onay]");
    await mt.sayfa.waitForSelector("[data-sayim-durumu='onaylandi']", { timeout: 20_000 });
    await mt.sayfa.click("[data-eylem='geri_cek']");
    await mt.sayfa.waitForSelector("[data-neden]");
    await duzen(mt.sayfa, "Geri çek penceresi 320 px");
    await ingilizce(mt.sayfa, "Geri çek penceresi");
    await mt.sayfa.getByRole("button", { name: "Difference is wrong" }).click();
    await mt.sayfa.click("[data-eylem-onay='geri_cek']");
    await mt.sayfa.waitForSelector("[data-sayim-durumu='geri_cekildi']", { timeout: 20_000 });
    const gk = await metinOf(mt.sayfa, "[data-durum-karti]");
    denetle(/Withdrawn/.test(gk) && /Reason: Difference is wrong/.test(gk), `geri çekildi, nedeniyle ("${gk.slice(0, 100)}")`);

    // İptal: Sayımlar listesinden (satırın eylemi), sayılırken
    await mt.sayfa.goto(`${BASE}${SAYIM_YOLU}/yeni`, { waitUntil: "networkidle" });
    await mt.sayfa.click("[data-kapsam-secenegi='tam'] input");
    await mt.sayfa.getByRole("button", { name: "Start count" }).click();
    await mt.sayfa.waitForURL(/\/panel\/magaza\/sayim\/\d+$/, { timeout: 20_000 });
    const belge3 = Number(/(\d+)$/.exec(mt.sayfa.url())![1]);
    await mt.sayfa.goto(`${BASE}${SAYIM_YOLU}`, { waitUntil: "networkidle" });
    const satirEylemleri = await mt.sayfa.evaluate((b) => [...document.querySelectorAll(`[data-sayim-satiri="${b}"] [data-satir-eylemleri] button`)].map((x) => x.textContent?.trim()), belge3);
    denetle(satirEylemleri.includes("Finish") && satirEylemleri.includes("Cancel count"), `listede sayılan sayımın eylemleri: ${JSON.stringify(satirEylemleri)}`);
    await duzen(mt.sayfa, "Sayımlar (eylemlerle) 320 px");
    await ingilizce(mt.sayfa, "Sayımlar");
    await ekran(mt.sayfa, "onay-sayimlar-320");
    await mt.sayfa.click(`[data-sayim-satiri="${belge3}"] [data-eylem='iptal']`);
    await mt.sayfa.waitForSelector("[data-neden]");
    await mt.sayfa.getByRole("button", { name: "Opened by mistake" }).click();
    await mt.sayfa.click("[data-eylem-onay='iptal']");
    await mt.sayfa.waitForSelector(`[data-sayim-satiri="${belge3}"][data-durum="iptal"]`, { timeout: 20_000 });
    denetle((await belgeOku(belge3)).durum === "iptal", "listeden iptal edildi");
    const rozet = await metinOf(mt.sayfa, `[data-sayim-satiri="${belge3}"]`);
    denetle(/Cancelled/.test(rozet), "satırın rozeti iptal");
    // Personel listede yalnız durumu görür: yetkilinin düğmeleri yok
    await p.sayfa.goto(`${BASE}${SAYIM_YOLU}`, { waitUntil: "networkidle" });
    const personelDugmeleri = await p.sayfa.evaluate(() => document.querySelectorAll("[data-satir-eylemleri] [data-eylem]").length);
    denetle(personelDugmeleri === 0, "personel listede iptal, geri çek ve saymaya devam görmez");
    await duzen(p.sayfa, "Sayımlar (personel) 320 px");
    const b = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, mudur, BILGISAYAR);
    await b.sayfa.goto(`${BASE}${SAYIM_YOLU}`, { waitUntil: "networkidle" });
    await duzen(b.sayfa, "Sayımlar 1280 px", false);
    await ekran(b.sayfa, "onay-sayimlar-1280");

    for (const x of [p, k, m, mt, b, y]) await x.baglam.close();
  } finally {
    await tarayici.close();
    if (sunucu) await sunucuyuKapat(sunucu);
    await sql.end();
    const { getDb } = await import("../src/server/db");
    await getDb().$client.end().catch(() => {});
  }
  if (hatalar.length) {
    console.log(`\n${hatalar.length} denetim düştü:\n- ${hatalar.join("\n- ")}`);
    process.exit(1);
  }
  console.log("\nHepsi geçti.");
}

declare global {
  interface Window {
    __sayimCizim?: { kod: string; an: number }[];
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
