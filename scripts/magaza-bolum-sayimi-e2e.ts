/**
 * Bölüm sayımının gerçek tarayıcı denemesi (docs/MAGAZA-STOK.md §16 › Bölüm sayımı). Kurulumu ve seçenekleri
 * scripts/magaza-depo-bolumu-e2e.ts ile aynıdır (E2E_PORT burada 3932); kasa, zamanlı benzetimle öykünülür
 * (tests/helpers/zamanli-kasa.ts).
 *
 * 1. Müdür (1280 px) bölümler sayfasındaki "Count this section" ile açar: bölüm seçili gelir, ikincisini ekler. Açık sayım varken
 *    yenisi istenince o sayım hangi adımın beklendiğini yazar.
 * 2. İki personel iki telefonda (320 ve 390 px) iki bölümü sayar: bölüm seçilmeden okutulan yazılmaz, bölüm seçilince imleç
 *    okutma kutusundadır (tuş tuş ve tek parça yazan okuyucu), biri bir süre çevrimdışıdır. Arada bölümü yazılmadan mal girer. Biri
 *    bölümünü bitirir: sunucu geç yanıt verirken sıradaki bölüm seçilir, yanıt seçimi değiştirmez; sayfa yenilenince biten bölüm
 *    seçili gelmez. Son okutmanın üzerinden yarım saat geçince bölüm yeniden sorulur. Sayıma bölüm eklenir.
 * 3. Bitir okutma olmayan bölümü sorar, yanıtlanmadan bitmez.
 * 4. Onay (müdür, 1280 px): dört toplam; baştan sayılacak ürün sayımı yeniden açtırır, telefonda listelenir ve yeniden okutulur.
 *    Bulunamayan ürünün üç yanıtının etkisi seçmeden yazar; "başka bölümde de kayıtlı", sayıma girmeyen ürün ve bilinmeyen barkod
 *    işaretlenmeden onay kapalı. Kasa uygulayınca sayılmayan bölüm olduğu gibi durur.
 * 5. Türkçe mağaza (320 px): deponun tek bölümü kendiliğinden seçilidir, bütün bölümler sayıldığı için Bölümsüz'de kalan sorulur.
 * 6. Sayım sürerken taşıma: yetkili (1280 px) yalnız sayımda olmayan iki bölüm arasında taşır ve geri alır, sayılan bölüm ve Bölümsüz
 *    seçilemez, "(in the count)" yazar. Seçiliyken sayıma eklenen bölüm reddedilir, seçim silinir. Sayan kişi (320 ve 390 px) hangi
 *    bölümlerin sayıldığını görmez ve taşıyamaz. Taşınan mal yeni bölümünde sayılınca toplam değişmez, ürünün yeri doğrudur. Türkçe mağaza (320 px).
 * 7. Bölümlü deponun tam sayımı sürerken mal gelir: bölümüyle gelen iki kez sayılmaz (fark 0), bölümsüz gelen ürün işaretle sayımın
 *    dışında kalır (1280 ve 320 px). Türkçe mağazada (390 px) onay ekranı açıkken belge geri çekilir: sayım bir kez kasaya döner.
 * 8. Okutulduktan sonra tamamlanan belge: bölüm sayımının onayı (1280 ve 320 px, Türkçe mağazada 390 ve 320 px) "Bu mal sayılan
 *    adetlerin içinde mi?" diye toplamlardan önce sorar; yanıtsızken Onayla kapalı, yanıt rakamları değiştirir, kasada doğru stok
 *    kalır. Sayımdan sonra tamamlanan eski belgede Tamamla penceresi malın iki kez girebileceğini söyler, engellemez.
 * Her ekranda yatay taşma yok, düğmeler en az 44 px; İngilizce mağazada Türkçe harf yok.
 *
 *   E2E_DATABASE_URL=postgres://localhost/lm_bolum_e2e npx tsx scripts/magaza-bolum-sayimi-e2e.ts
 *
 * `next build` yerine geliştirme sunucusuyla: E2E_GELISTIRME=1. Mağaza'nın kendi bölümleri ve bölüm adları: magaza-bolumleri-e2e.ts
 */

import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import postgres from "postgres";

import { yalnizBuAdres } from "../src/server/db/adres";
import type { ZamanliKasa } from "../tests/helpers/zamanli-kasa";
import { sahteKamera } from "./sahte-kamera";
import { isLocalDbUrl } from "./test-db";

const root = process.cwd();
const yukle = createRequire(join(root, "package.json"));
const DB_URL = process.env.E2E_DATABASE_URL?.trim() ?? "";
const PORT = Number(process.env.E2E_PORT ?? 3932);
const BASE = `http://localhost:${PORT}`;
const EKRAN = process.env.E2E_EKRAN?.trim() || null;
/** Derleme yerine `next dev`: sayfa ilk açılışta derlenir, süreler uzar */
const GELISTIRME = process.env.E2E_GELISTIRME === "1";
const SUBE = "e2e-bsayim";
const SUBE_TR = "e2e-bsayim-tr";
const EPOSTALAR = ["e2e-bsayim-mudur@ornek.test", "e2e-bsayim-p1@ornek.test", "e2e-bsayim-p2@ornek.test", "e2e-bsayim-tr@ornek.test"];
const BOLUMLER = "/panel/magaza/bolumler";
const SAYIM = "/panel/magaza/sayim";
const TASIMA = "/panel/magaza/bolumler-arasi";

interface Oge {
  boundingBox(): Promise<{ width: number; height: number } | null>;
  isVisible(): Promise<boolean>;
  evaluate<T>(f: (e: Element) => T): Promise<T>;
}
interface Istek {
  request(): { method(): string };
  continue(): Promise<void>;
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
  check(s: string): Promise<void>;
  fill(s: string, v: string): Promise<void>;
  selectOption(s: string, v: string): Promise<unknown>;
  focus(s: string): Promise<void>;
  isDisabled(s: string): Promise<boolean>;
  isChecked(s: string): Promise<boolean>;
  keyboard: { type(t: string, o?: { delay?: number }): Promise<void>; insertText(t: string): Promise<void>; press(k: string): Promise<void> };
  mouse: { move(x: number, y: number, o?: { steps?: number }): Promise<void>; down(): Promise<void>; up(): Promise<void> };
  route(adres: string, f: (r: Istek) => Promise<void>): Promise<void>;
  unroute(adres: string): Promise<void>;
  screenshot(o: Record<string, unknown>): Promise<unknown>;
  addInitScript(betik: string): Promise<void>;
  on(olay: "pageerror", f: (e: Error) => void): void;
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
const kodOf = (i: number) => ean13(`629${String(900 + i).padStart(9, "0")}`);
/** 0: yerleşen, 1: bulunamayan, 2: başka bölümde de kayıtlı, 3: eksik, 4: Bölümsüz'de kalan, 5: baştan sayılacak, 6: sayıma girmeyen (barkodu başka ürünün stok kodu) */
const URUNLER = ["Duvet Cover Beige", "Bath Towel Grey", "Table Runner Linen", "Cushion Cover Blue", "Kitchen Apron Red", "Wool Blanket", "Door Mat"];
const BILINMEYEN = kodOf(77);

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
  const ozellik = sql.array(["barkod", "varyant", "stok", "malkabul", "sayim", "icdepo"]);
  for (const [id, ad, ulke, para, dil, sira] of [
    [SUBE, "Kilimani sections E2E", "KE", "KES", "en", 57],
    [SUBE_TR, "Bölüm sayımı E2E", "TR", "TRY", "tr", 58],
  ] as const) {
    await sql`DELETE FROM branches WHERE id = ${id}`;
    await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order, country, currency, business_type, sector, locale, features)
              VALUES (${id}, ${ad}, 'fiziksel', 'asilpos', true, ${sira}, ${ulke}, ${para}, 'perakende', 'ev_yasam', ${dil}, ${ozellik})`;
    await sql`INSERT INTO integration_state (key, value) VALUES (${`pos_kasa_stok:${id}`}, ${sql.json({ seviye: 4, at: new Date().toISOString() })}) ON CONFLICT (key) DO UPDATE SET value = excluded.value`;
  }
  const urunAc = async (sube: string, ad: string, i: number) => (await sql<{ id: number }[]>`INSERT INTO perakende_urunler (branch_id, ad, barkod, kategori_yolu, satis_birimi, fiyat) VALUES (${sube}, ${ad}, ${kodOf(i)}, 'Bedroom', 'adet', ${100_000 + i}) RETURNING id`)[0].id;
  const depoAc = async (sube: string, ad: string, bolumler: string[]) => {
    const [d] = await sql<{ id: number }[]>`INSERT INTO magaza_depolari (branch_id, ad) VALUES (${sube}, ${ad}) RETURNING id`;
    const l: number[] = [];
    for (const x of bolumler) l.push((await sql<{ id: number }[]>`INSERT INTO magaza_depo_bolumleri (branch_id, depo_id, ad) VALUES (${sube}, ${d.id}, ${x}) RETURNING id`)[0].id);
    return { id: d.id, bolum: l };
  };
  const reyonAc = async (ad: string) => (await sql<{ id: number }[]>`INSERT INTO magaza_depo_bolumleri (branch_id, depo_id, ad) VALUES (${SUBE}, NULL, ${ad}) RETURNING id`)[0].id;
  const urun: number[] = [];
  for (const [i, ad] of URUNLER.entries()) urun.push(await urunAc(SUBE, ad, i));
  await sql`INSERT INTO perakende_urunler (branch_id, ad, sku, kategori_yolu, satis_birimi, fiyat) VALUES (${SUBE}, 'Door Mat Old Code', ${kodOf(6)}, 'Bedroom', 'adet', 90000)`;
  return {
    mudur: await kisi("Wanjiru", EPOSTALAR[0], "manager", SUBE),
    p1: await kisi("Otieno", EPOSTALAR[1], "staff", SUBE),
    p2: await kisi("Achieng", EPOSTALAR[2], "staff", SUBE),
    tr: await kisi("Deniz", EPOSTALAR[3], "manager", SUBE_TR),
    urun,
    urunTr: await urunAc(SUBE_TR, "Nevresim takımı çift kişilik bej", 0),
    tasinan: await urunAc(SUBE, "Linen Napkin", 10),
    ikisinde: await urunAc(SUBE, "Tea Towel", 11),
    /** Tam sayımın depoları: 0 kaydı hareketle doğrulanan, 1 hareketi karışan, 2 hareketsiz; Türkçe mağazada karışan */
    tam: [await urunAc(SUBE, "Bath Mat Cream", 12), await urunAc(SUBE, "Curtain Panel Sage", 13), await urunAc(SUBE, "Glass Jar", 14)],
    tamTr: await urunAc(SUBE_TR, "Pamuklu battaniye tek kişilik gri", 12),
    tamDepo: await depoAc(SUBE, "Annex", ["Rack A", "Rack B"]),
    tamDepoTr: await depoAc(SUBE_TR, "Ek depo", ["Sol raf", "Sağ raf"]),
    /** Geç tamamlanan belgenin malı ve bölümleri: İngilizcede Mağaza'nın reyonları, Türkçede ayrı depo */
    gec: [await urunAc(SUBE, "Cotton Bath Towel Large Sand", 20), await urunAc(SUBE, "Ceramic Mug", 21), await urunAc(SUBE, "Oak Serving Tray", 22)],
    gecTr: await urunAc(SUBE_TR, "Çift kişilik pamuklu yorgan kılıfı seti", 20),
    reyon: [await reyonAc("Aisle 1"), await reyonAc("Aisle 2")],
    gecDepoTr: await depoAc(SUBE_TR, "Üst kat depo", ["Uzun raf", "Kısa raf"]),
    depo: await depoAc(SUBE, "Back room", ["Shelf A", "Shelf B", "Shelf C", "Cage left wall by the loading door"]),
    depoTr: await depoAc(SUBE_TR, "Arka depo", ["Giriş rafı"]),
  };
}

const telefon = (width: number) => ({ viewport: { width, height: 720 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: "en-GB" });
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
    20_000,
    "kuyruk boşalmadı",
  );
const birak = (s: Sayfa) => s.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
/**
 * Sayfaya gelen son `n` tuşun ortalama ve en uzun aralığı (ms). Yüklü makinede tuşlar okuyucu hızının altına düşerse sayfa onları haklı
 * olarak okutma saymaz (src/lib/barkod/algilayici.ts › ARALIK_UST_MS, KOPMA_MS): düşen denemede suçun kimde olduğu buradan okunur
 */
const tusAraligi = (s: Sayfa, n: number) =>
  s.evaluate((k) => {
    const l = ((window as unknown as { __tuslar?: number[] }).__tuslar ?? []).slice(-k);
    const ara = l.slice(1).map((x, i) => x - l[i]);
    return { ortalama: Math.round(ara.reduce((x, y) => x + y, 0) / Math.max(1, ara.length)), uzun: Math.round(Math.max(0, ...ara)) };
  }, n);
/** Okuyucu gibi: karakterler ve Enter; satır çizilene kadar */
async function okut(s: Sayfa, kod: string, kez = 1): Promise<void> {
  for (let i = 0; i < kez; i++) {
    const once = await s.evaluate(() => window.__sayimCizim?.length ?? 0);
    await s.keyboard.type(kod, { delay: 4 });
    await s.keyboard.press("Enter");
    const cizildi = await s.waitForFunction((n) => (window.__sayimCizim?.length ?? 0) > n, once, { timeout: 10_000 }).then(() => true, () => false);
    const { ortalama, uzun } = await tusAraligi(s, kod.length);
    if (uzun >= 100 || ortalama > 35) console.log(`  ! tuşlar okuyucudan yavaş geldi (ortalama ${ortalama} ms, en uzun ${uzun} ms): makine yüklü, ${kod} bölünmüş ya da sayılmamış olabilir`);
    if (!cizildi) throw new Error(`okutma çizilmedi: ${kod}, ${i + 1}. kez (tuş aralığı ortalama ${ortalama} ms, en uzun ${uzun} ms)`);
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

function sunucuyuAc(env: Record<string, string>): ChildProcess {
  const p = spawn(process.execPath, [join(root, "node_modules/next/dist/bin/next"), GELISTIRME ? "dev" : "start", "-p", String(PORT)], { cwd: root, env: { ...process.env, ...env, NODE_ENV: GELISTIRME ? "development" : "production", PORT: String(PORT) }, stdio: ["ignore", "pipe", "pipe"] });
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
  const bs = await import("../src/server/perakende/bolum-sayimi");
  const { rafSozleri } = await import("../src/server/perakende/raf-yeri");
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
    s.on("pageerror", (e) => hatalar.push(`sayfa hatası (${k.name}): ${e.message}`));
    await s.addInitScript(`var __name = (f) => f; window.__yerelKalsin = false; window.__tuslar = []; addEventListener("keydown", (e) => { if (e.key.length === 1) window.__tuslar.push(e.timeStamp); }, true); (${sahteKamera.toString()})();`);
    return { s, baglam };
  };
  const ekran = async (s: Sayfa, ad: string) => {
    if (EKRAN) await s.screenshot({ path: join(EKRAN, `${ad}.png`), fullPage: true });
  };
  const hazir = (s: Sayfa) => s.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
  const belgeNo = (s: Sayfa) => Number(/\/(\d+)(\?|$)/.exec(s.url())![1]);
  const durumOf = async (id: number) => (await sql<{ durum: string }[]>`SELECT durum FROM magaza_stok_belgeleri WHERE id = ${id}`)[0].durum;
  /** Başlangıç stoğu, bir saat önce: bölümlerin kaydı ve Bölümsüz */
  const baslangic = async (kasa: ZamanliKasa, sube: string, depo: number, urun: number, bolumler: [number, number][], bolumsuz: number) => {
    const an = new Date(Date.now() - 3_600_000);
    for (const [bolum, n] of bolumler) await sql`INSERT INTO magaza_stok_bolum_hareketleri (branch_id, bolum_id, urun_id, islem_id, miktar, an) VALUES (${sube}, ${bolum}, ${urun}, ${randomUUID()}, ${n}, ${an})`;
    kasa.oyna(depo, urun, an.getTime(), bolumsuz + bolumler.reduce((a, [, n]) => a + n, 0));
  };
  /** Deponun kaydı: bölüm sırasına göre adetler ve Bölümsüz */
  const kayit = async (kasa: ZamanliKasa, depo: { id: number; bolum: number[] }, urun: number) => {
    const l = await sql<{ bolum_id: number; n: number }[]>`SELECT bolum_id, sum(miktar)::int AS n FROM magaza_stok_bolum_hareketleri WHERE urun_id = ${urun} GROUP BY 1`;
    const bolumler = depo.bolum.map((id) => l.find((x) => x.bolum_id === id)?.n ?? 0);
    return [...bolumler, kasa.stok(depo.id, urun) - bolumler.reduce((a, n) => a + n, 0)].join(",");
  };
  /** Belgenin sorusu yanıtlanır, sayfa yeni rakamlarla gelir. Çıkan malın "evet"i: sayılırken çıkmıştı */
  const belgeyiYanitla = async (s: Sayfa, belge: number, yanit: "evet" | "hayir") => {
    const surum = async () => (await sql<{ surum: number }[]>`SELECT surum FROM magaza_stok_belgeleri WHERE id = ${belgeNo(s)}`)[0].surum;
    const once = await surum();
    await s.check(`[data-belge-yaniti='${belge}:${yanit}']`);
    await bekle(async () => (await surum()) > once, 15_000, "yanıt yazılmadı");
    await bekle(() => s.isChecked(`[data-belge-yaniti='${belge}:${yanit}']`), 15_000, "yanıt seçili görünmedi");
    await new Promise((ok) => setTimeout(ok, 800));
  };
  const onayAcik = (s: Sayfa) => s.waitForSelector("[data-bolum-onay-paneli]", { timeout: 20_000 });

  try {
    const v = await hazirla(sql);
    const [rafA, rafB, rafC, kafes] = v.depo.bolum;
    const kasa = new Kasa(db, SUBE, "KASA-e2e-bsayim", kasaModulleri);
    const kasaTr = new Kasa(db, SUBE_TR, "KASA-e2e-bsayim-tr", kasaModulleri);
    for (const [i, bolumler, bolumsuz] of [
      [0, [], 10],
      [1, [[rafA, 5]], 0],
      [2, [[rafA, 2], [rafC, 3]], 0],
      [3, [[rafA, 5]], 0],
      [4, [], 4],
      [5, [], 2],
      [6, [[rafA, 2]], 0],
    ] as [number, [number, number][], number][])
      await baslangic(kasa, SUBE, v.depo.id, v.urun[i], bolumler, bolumsuz);
    await baslangic(kasaTr, SUBE_TR, v.depoTr.id, v.urunTr, [], 5);
    await kasa.ozet();
    await kasaTr.ozet();
    sunucu = sunucuyuAc({ ...yalnizBuAdres(DB_URL), AUTH_SECRET, ADMIN_2FA_OPTIONAL: "1" });
    await bekle(async () => (await fetch(`${BASE}/giris`, { redirect: "manual" })).status < 500, GELISTIRME ? 240_000 : 60_000, "sunucu açılmadı");
    if (GELISTIRME) {
      // Sayfalar baştan derlenir: denemenin süreleri derlemeyi beklemesin
      const isin = await oturumlu(v.mudur, BILGISAYAR);
      for (const yol of [`${BOLUMLER}?yer=${v.depo.id}`, `${SAYIM}/yeni`, `${SAYIM}/1`, SAYIM, `${TASIMA}?depo=${v.depo.id}`]) await isin.s.goto(`${BASE}${yol}`, { waitUntil: "load", timeout: 240_000 });
      await isin.baglam.close();
    }
    console.log(`Sunucu ${BASE}, Chromium ${tarayici.version()}`);

    console.log("1. Aç (müdür, 1280 px)");
    const m = await oturumlu(v.mudur, BILGISAYAR);
    await m.s.goto(`${BASE}${BOLUMLER}?yer=${v.depo.id}`, { waitUntil: "networkidle" });
    await m.s.click(`[data-bolumu-say='${rafA}']`);
    await m.s.waitForSelector("[data-bolum-secimi]", { timeout: 20_000 });
    denetle(await m.s.isChecked("[data-kapsam-secenegi='bolum'] input"), "bölüm sayımı seçili gelir");
    denetle((await m.s.isChecked(`[data-sayilacak-bolum='${rafA}']`)) && !(await m.s.isChecked(`[data-sayilacak-bolum='${rafB}']`)), "yalnız o bölüm işaretli");
    await m.s.click("[data-kapsam-secenegi='tam'] input");
    denetle((await ozellikOf(m.s, "#sayim-yer option:checked", "value")) === String(v.depo.id), "tam sayıma geçince seçilen yer değişmez");
    await m.s.click("[data-kapsam-secenegi='bolum'] input");
    await m.s.click("[data-hepsini-sec]");
    denetle((await m.s.$$("[data-sayilacak-bolum]:checked")).length === 4, "hepsini seç");
    for (const x of [rafC, kafes]) await m.s.click(`[data-sayilacak-bolum='${x}']`);
    await duzen(m.s, "Sayım aç 1280 px", "main form");
    await ekran(m.s, "1-ac-1280");
    await m.s.click("main form button[type='submit']");
    await m.s.waitForURL(/\/sayim\/\d+$/, { timeout: 20_000 });
    const id = belgeNo(m.s);
    await bekle(async () => /Section count: Shelf A, Shelf B/.test(await metinOf(m.s, "main")), 10_000, "başlıkta sayılan bölümler");
    await m.s.goto(`${BASE}${SAYIM}/yeni`, { waitUntil: "networkidle" });
    denetle(await varMi(m.s, "main form"), "öbür yer boşken form boş yerle açılır");
    await m.s.selectOption("#sayim-yer", String(v.depo.id));
    await bekle(() => varMi(m.s, "[data-yerin-acik-sayimi]"), 5_000, "sayılan yer seçilince katılma kartı");
    denetle(/section count #\d+ is in progress\. Join it and scan your own section/.test(await metinOf(m.s, "[data-yerin-acik-sayimi]")) && !(await varMi(m.s, "main form")), "aynı yere yenisi istenince süren sayıma katılınır");
    await duzen(m.s, "Sayıma katıl 1280 px", "main");
    await ekran(m.s, "1-katil-1280");
    await m.s.goto(`${BASE}${SAYIM}`, { waitUntil: "networkidle" });
    denetle((await ozellikOf(m.s, "[data-acik-sayim]", "data-acik-sayim")) === "sayiliyor" && (await varMi(m.s, `[data-acik-sayima-git='${id}']`)) && (await varMi(m.s, "[data-sayim-ac]")), "listede katılma düğmesi; boş yer için Sayım aç durur");
    await ekran(m.s, "1-liste-1280");

    console.log("2. İki telefon, iki bölüm");
    const a = await oturumlu(v.p1, telefon(320));
    const c = await oturumlu(v.p2, telefon(390));
    await Promise.all([a, c].map((x) => x.s.goto(`${BASE}${SAYIM}/${id}`, { waitUntil: "networkidle" })));
    await Promise.all([hazir(a.s), hazir(c.s)]);
    denetle((await varMi(a.s, "[data-bolum-sorusu]")) && !(await varMi(a.s, "[data-bolum-sorusu] [data-bolum-secenegi='yok']")), "bölüm sorulur, Bölümsüz seçenek değil");
    await birak(a.s);
    await a.s.keyboard.type(kodOf(0), { delay: 4 });
    await a.s.keyboard.press("Enter");
    await bekle(async () => /Not recorded: choose the section/.test(await metinOf(a.s, "[data-sayim-ekrani]")), 5_000, "bölüm seçilmeden okutma uyarısı");
    denetle(!(await sql`SELECT 1 FROM magaza_stok_okutmalari WHERE belge_id = ${id}`).length && (await bekleyen(a.s)) === 0, "bölüm seçilmeden okutulan yazılmaz");
    await duzen(a.s, "Bölüm sorusu 320 px", "[data-sayim-ekrani]");
    await ekran(a.s, "2-soru-320");
    await a.s.click(`[data-bolum-sorusu] [data-bolum-secenegi='${rafA}']`);
    await c.s.click(`[data-bolum-sorusu] [data-bolum-secenegi='${rafB}']`);
    await Promise.all([a.s.waitForSelector("[data-bolum-secici]"), c.s.waitForSelector("[data-bolum-secici]")]);
    const kutuda = (s: Sayfa) => s.evaluate(() => document.activeElement?.hasAttribute("data-barkod-kutusu") ?? false);
    denetle((await kutuda(a.s)) && (await kutuda(c.s)), "bölüm seçilince imleç okutma kutusunda");
    await c.baglam.setOffline(true);
    await okut(c.s, kodOf(0), 4);
    await okut(c.s, kodOf(4));
    // Kutuya tuş tuş, sonra tek parça yazan okuyucu; kalanı imleç kutuda değilken
    await okut(a.s, kodOf(0));
    const cizilen = await a.s.evaluate(() => window.__sayimCizim?.length ?? 0);
    await a.s.keyboard.insertText(kodOf(0));
    await a.s.keyboard.press("Enter");
    await a.s.waitForFunction((n) => (window.__sayimCizim?.length ?? 0) > n, cizilen, { timeout: 10_000 });
    await birak(a.s);
    await okut(a.s, kodOf(0), 4);
    await okut(a.s, kodOf(6));
    await okut(a.s, kodOf(2), 4);
    await okut(a.s, kodOf(3), 2);
    // Adet düzeltilip kaydedilince imleç kutuya döner: yalnız kutuya yazan okuyucunun sıradaki okutması kaybolmaz
    await a.s.click("button:has-text('Change quantity')");
    await a.s.click("form[aria-label$='change quantity'] button[type='submit']");
    await bekle(() => kutuda(a.s), 3_000, "adet kaydedilince imleç kutuya dönmedi");
    const duzeltilince = await a.s.evaluate(() => window.__sayimCizim?.length ?? 0);
    await a.s.keyboard.insertText(kodOf(3));
    await a.s.keyboard.press("Enter");
    await a.s.waitForFunction((n) => (window.__sayimCizim?.length ?? 0) > n, duzeltilince, { timeout: 10_000 });
    denetle(true, "adet düzeltilince sıradaki okutma kaybolmaz");
    // Sunucuyu bekleyip kapanan pencere (okutmanın bölümünü değiştirme, sonra geri alma) ve telefonun menüsü
    await bosKuyruk(a.s);
    for (const hedef of [rafB, rafA]) {
      await a.s.click("button:has-text('Change section')");
      await a.s.click(`[data-bolum-tasi] [data-bolum-secenegi='${hedef}']`);
      await a.s.waitForSelector("[data-bolum-tasi]", { state: "detached", timeout: 10_000 });
      await bekle(() => kutuda(a.s), 3_000, "bölüm değişince imleç kutuya dönmedi");
    }
    await a.s.click("button[aria-haspopup='dialog'][aria-label*='enu']:visible");
    await a.s.waitForSelector("[role='dialog'][aria-label]", { timeout: 5_000 });
    denetle(!(await kutuda(a.s)), "menü açıkken imleç kutuda değil");
    // Menünün kendi düğmesi: aynı adlı perdenin ortası, menü kayıp yerine oturunca onun altında kalır
    await a.s.click("[role='dialog'] button[aria-label='Close menu']");
    await a.s.waitForSelector("[role='dialog'][aria-label]", { state: "detached", timeout: 5_000 });
    await bekle(() => kutuda(a.s), 3_000, "menü kapanınca imleç kutuya dönmedi");
    denetle(true, "bölüm değişince ve menü kapanınca imleç kutuya döner");
    await okut(a.s, kodOf(5), 2);
    await okut(a.s, BILINMEYEN);
    await bosKuyruk(a.s);
    denetle(!(await sql`SELECT 1 FROM magaza_stok_okutmalari WHERE belge_id = ${id} AND bolum_id = ${rafB}`).length, "çevrimdışı telefonun okutmaları bekliyor");
    await c.baglam.setOffline(false);
    await c.s.evaluate(() => window.dispatchEvent(new Event("online")));
    await bosKuyruk(c.s);
    const okutulan = Object.fromEntries((await sql<{ bolum_id: number; n: number }[]>`SELECT bolum_id, sum(adet)::int AS n FROM magaza_stok_okutmalari WHERE belge_id = ${id} GROUP BY 1`).map((x) => [x.bolum_id, x.n]));
    denetle(okutulan[rafA] === 17 && okutulan[rafB] === 5 && Object.keys(okutulan).length === 2, `herkes kendi bölümüne yazdı (${JSON.stringify(okutulan)})`);
    // Birlikte sayım: iki ekran birbirini bölümüyle yazar, adet yazmaz; başkasının bölümü seçilince uyarır
    await bekle(async () => new RegExp(`Counting with you: ${v.p2.name} \\(Shelf B\\)`).test(await metinOf(a.s, "[data-sayim-ekrani]")), 15_000, "öbür sayan ve bölümü");
    await bekle(async () => new RegExp(`Counting with you: ${v.p1.name} \\(Shelf A\\)`).test(await metinOf(c.s, "[data-sayim-ekrani]")), 15_000, "öbür telefonda da");
    await duzen(a.s, "Birlikte sayım 320 px", "[data-birlikte-sayanlar]");
    await ekran(a.s, "2-birlikte-320");
    await a.s.click("[data-bolum-secici]");
    await a.s.waitForSelector(`dialog[open] [data-bolum-secenegi='${rafB}']`);
    denetle((await metinOf(a.s, `dialog[open] [data-bolum-secenegi='${rafB}']`)).includes(`Counting now: ${v.p2.name}`), "bölüm listesinde sayanın adı");
    await ekran(a.s, "2-birlikte-liste-320");
    await a.s.click(`dialog[open] [data-bolum-secenegi='${rafB}']`);
    await bekle(async () => (await varMi(a.s, "[data-ayni-bolum]")) && /counted twice/.test(await metinOf(a.s, "[data-birlikte-sayanlar]")), 5_000, "aynı bölümü seçince uyarı");
    await ekran(a.s, "2-birlikte-ayni-320");
    await a.s.click("[data-bolum-secici]");
    await a.s.click(`dialog[open] [data-bolum-secenegi='${rafA}']`);
    await a.s.waitForSelector("dialog[open]", { state: "detached", timeout: 5_000 });
    denetle(!(await varMi(a.s, "[data-ayni-bolum]")), "kendi bölümüne dönünce uyarı kalkar");
    // Bölümü yazılmadan giren mal: A sayıldıktan sonra gelir, B'ye konur ve orada okutulur
    const mal = (await b.belgeAc(v.mudur, SUBE, { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Late delivery", depo: v.depo.id }, db)).id;
    const simdi = new Date().toISOString();
    await b.okutmalariYaz(v.mudur, mal, { cihaz: "telefon-wanjiru-1", cihazAdi: "Zebra 2", gonderim: simdi, olaylar: [{ id: randomUUID(), zaman: simdi, adet: 3, urunId: v.urun[5], bolumId: null }] }, db);
    await b.belgeyiTamamla(v.mudur, mal, db, null, null, [v.urun[5]]);
    denetle((await kasa.uygula(mal)) === "uygulandi", "mal kabul sayım sürerken uygulandı");
    await birak(c.s);
    await okut(c.s, kodOf(5), 3);
    await bosKuyruk(c.s);
    // Sunucu geç yanıt verir: sıradaki bölüm beklemeden sorulur ve seçilir
    await c.s.route("**/*", async (r) => {
      if (r.request().method() === "POST") await new Promise((ok) => setTimeout(ok, 1_500));
      await r.continue();
    });
    await c.s.click(`[data-bolum-bitti='${rafB}']`);
    await c.s.click(`[data-bolum-sorusu] [data-bolum-secenegi='${rafA}']`, { timeout: 1_000 });
    denetle(!(await varMi(c.s, `[data-sayilan-bolum='${rafB}'][data-bolum-durumu='bitti']`)), "bölüm bitince sıradaki, yanıt beklenmeden sorulur");
    await c.s.waitForSelector(`[data-sayilan-bolum='${rafB}'][data-bolum-durumu='bitti']`, { timeout: 15_000 });
    denetle((await ozellikOf(c.s, "[data-bolum-secici]", "data-bolum-secici")) === String(rafA), "geç gelen yanıt seçimi değiştirmez");
    await c.s.unroute("**/*");
    await c.s.click(`[data-bolum-bitti='${rafA}']`);
    await c.s.waitForSelector(`[data-sayilan-bolum='${rafA}'][data-bolum-durumu='bitti']`, { timeout: 15_000 });
    await c.s.reload({ waitUntil: "networkidle" });
    await hazir(c.s);
    denetle((await varMi(c.s, "[data-bolum-sorusu]")) && !(await varMi(c.s, "[data-bolum-secici]")), "sayfa yenilenince biten bölüm seçili gelmez");
    await a.s.evaluate((n) => localStorage.setItem(`asilpos.sayim.son-okutma:${n}`, String(Date.now() - 31 * 60_000)), id);
    await a.s.reload({ waitUntil: "networkidle" });
    await hazir(a.s);
    await a.s.waitForSelector("[data-bolum-sorusu]", { timeout: 10_000 });
    denetle(/half an hour since your last scan/.test(await metinOf(a.s, "[data-bolum-sorusu]")), "yarım saat sonra bölüm yeniden sorulur");
    await bekle(async () => (await ozellikOf(a.s, `[data-sayilan-bolum='${rafB}']`, "data-bolum-durumu")) === "bitti", 10_000, "öbür telefon bölümün bittiğini görmedi");
    await a.s.click("[data-bolum-ekle]");
    await a.s.click(`[data-bolum-ekle-penceresi] [data-bolum-secenegi='${kafes}']`);
    await bekle(async () => (await ozellikOf(a.s, `[data-sayilan-bolum='${kafes}']`, "data-bolum-durumu")) === "baslanmadi", 15_000, "bölüm eklenmedi");
    denetle((await ozellikOf(a.s, "[data-bolum-secici]", "data-bolum-secici")) === String(kafes), "eklenen bölüm seçilir");
    await duzen(a.s, "Okutma ekranı 320 px", "[data-sayim-ekrani]");
    await ekran(a.s, "2-okutma-320");

    console.log("3. Sayım biter");
    const bitir = async (s: Sayfa) => {
      await s.click("[data-sayim-bitir]");
      await s.waitForSelector("[data-bos-bolumler]", { timeout: 15_000 });
    };
    await bitir(a.s);
    denetle((await a.s.isDisabled("[data-bitir-onay]")) && (await ozellikOf(a.s, "[data-bos-bolum]", "data-bos-bolum")) === String(kafes), "okutma olmayan bölüm sorulur, yanıtlanmadan bitmez");
    await duzen(a.s, "Bitir 320 px", "dialog[open]");
    await a.s.click(`[data-bos-bolum='${kafes}'] [data-bos-yaniti='sayilmadi']`);
    await ekran(a.s, "3-bitir-320");
    await a.s.click("[data-bitir-onay]");
    await bekle(async () => (await durumOf(id)) === "kasada", 15_000, "sayım bitmedi");
    denetle(!/\b(expected|difference)\b/i.test(await metinOf(a.s, "main [data-durum-karti]")), "sayan fark ve beklenen görmez");

    console.log("4. Onay (müdür)");
    await kasa.sonuc(id);
    await m.s.goto(`${BASE}${SAYIM}/${id}`, { waitUntil: "networkidle" });
    await onayAcik(m.s);
    denetle((await ozellikOf(m.s, "[data-onay-engeli]", "data-onay-engeli")) === "yanitlayin" && (await m.s.isDisabled("[data-onayla]")), "sayım sürerken bölümsüz gelen mal önce sorulur");
    denetle(/Yes leaves 5 in total, No means you need to count this product again/.test(await metinOf(m.s, "[data-onay-kutusu='sonraki']")), "yanıtların sonucu yazar");
    await belgeyiYanitla(m.s, mal, "hayir");
    denetle((await ozellikOf(m.s, "[data-onay-engeli]", "data-onay-engeli")) === "yeniden" && (await m.s.isDisabled("[data-onayla]")), "baştan sayılacak ürün varken onay kapalı");
    denetle(!(await varMi(m.s, "[data-fark-listesi]")), "onaydan önce fark listesi yok");
    await ekran(m.s, "4-onay-ilk-1280");
    await m.s.click(`[data-yeniden-urun='${v.urun[5]}'] input`);
    await m.s.click("[data-bastan-say]");
    await m.s.click("[data-soru-onay]");
    await bekle(async () => (await durumOf(id)) === "sayiliyor", 15_000, "baştan say");
    await a.s.goto(`${BASE}${SAYIM}/${id}`, { waitUntil: "networkidle" });
    await hazir(a.s);
    await a.s.waitForSelector(`[data-yeniden-urun='${v.urun[5]}']`, { timeout: 10_000 });
    denetle((await varMi(a.s, "[data-bolum-sorusu]")) && !(await varMi(a.s, `[data-bolum-sorusu] ul:not([data-eklenebilir-bolumler]) [data-bolum-secenegi='${kafes}']`)), "sayılmadı denen bölüm seçili kalmaz ve sorulmaz");
    denetle(await varMi(a.s, `[data-bolum-sorusu] [data-eklenebilir-bolumler] [data-bolum-secenegi='${kafes}']`), "sayımda olmayan bölümler ayrı başlıkta");
    denetle(!/Shelf/.test(await metinOf(a.s, "[data-yeniden-sayilacaklar]")), "baştan sayılacak ürünün kayıtlı yeri yazılmaz");
    for (const [raf, n] of [[rafA, 2], [rafB, 3]]) {
      if (await varMi(a.s, "[data-bolum-sorusu]")) await a.s.click(`[data-bolum-sorusu] [data-bolum-secenegi='${raf}']`);
      else {
        await a.s.click("[data-bolum-secici]");
        await a.s.click(`dialog[open] [data-bolum-secenegi='${raf}']`);
      }
      await bekle(async () => (await ozellikOf(a.s, "[data-bolum-secici]", "data-bolum-secici")) === String(raf), 10_000, "bölüm seçilmedi");
      await birak(a.s);
      await okut(a.s, kodOf(5), n);
    }
    await bosKuyruk(a.s);
    await bekle(async () => (await ozellikOf(a.s, `[data-yeniden-urun='${v.urun[5]}']`, "data-tamam")) !== null, 15_000, "yeniden okutuldu yazmadı");
    await duzen(a.s, "Baştan sayılacaklar 320 px", "[data-sayim-ekrani]");
    await ekran(a.s, "4-yeniden-320");
    await bitir(a.s);
    denetle(await a.s.isChecked(`[data-bos-bolum='${kafes}'] [data-bos-yaniti='sayilmadi']`), "önceki yanıt seçili gelir");
    await a.s.click("[data-bitir-onay]");
    await bekle(async () => (await durumOf(id)) === "kasada", 15_000, "ikinci bitiş");
    await kasa.sonuc(id);
    await m.s.goto(`${BASE}${SAYIM}/${id}`, { waitUntil: "networkidle" });
    await onayAcik(m.s);
    denetle(!(await varMi(m.s, "[data-onay-kutusu='yeniden']")), "baştan sayılan ürün çözüldü");
    denetle((await ozellikOf(m.s, "[data-onay-engeli]", "data-onay-engeli")) === "bulunamayan", "bulunamayan ürün yanıt bekler");
    const etki = async (x: string) => m.s.evaluate((q) => document.querySelector(`[data-yanit='${q}']`)?.closest("label")?.textContent ?? "", x);
    denetle(/doesn't change/.test(await etki("bolumsuz")) && /changes by −5/.test(await etki("sifirla")), "yanıtların deponun toplamına etkisi seçmeden yazar");
    await m.s.click("[data-yanit='bolumsuz']");
    const adet = (x: string) => ozellikOf(m.s, `[data-toplam='${x}']`, "data-adet");
    // Yerleşen: 10 + 1 + 5; kalan: bulunamayan 5 ve sayılmayan 3
    denetle([await adet("yerlesen"), await adet("fazla"), await adet("eksik"), await adet("kalan")].join() === "16,2,2,8", `dört toplam (${[await adet("yerlesen"), await adet("fazla"), await adet("eksik"), await adet("kalan")].join()})`);
    denetle(/clear once the other sections are counted/.test(await metinOf(m.s, "[data-toplam='kalan']")), "öteki bölümler sayılınca netleşir");
    denetle((await m.s.isDisabled("[data-onayla]")) && (await varMi(m.s, `[data-baska-bolum='${rafC}']`)), "başka bölümde de kayıtlı ürün işaret ister, bölümü eklenebilir");
    await m.s.click("[data-onay-isareti='baska']");
    await m.s.click("[data-onay-isareti='bilinmeyen']");
    denetle((await m.s.isDisabled("[data-onayla]")) && /Door Mat[^]*Counted: 1/.test(await metinOf(m.s, "[data-onay-kutusu='disarida']")), "okutulup sayıma girmeyen ürün işaret ister");
    await m.s.click("[data-onay-isareti='disarida']");
    denetle(!(await m.s.isDisabled("[data-onayla]")), "işaretler tamamlanınca onay açılır");
    await m.s.click("[data-kalani-gor]");
    denetle((await ozellikOf(m.s, "[data-onay-urunleri]", "data-onay-urunleri")) === "2", "Bölümsüz'de kalan ürünler süzülür");
    await m.s.click("[data-hepsini-goster]");
    await duzen(m.s, "Onay 1280 px", "[data-bolum-onay-paneli]");
    await ekran(m.s, "4-onay-1280");
    // Aynı ekran müdürün telefonunda; yanıt ve işaret o ekranda verilmedi
    const t = await oturumlu(v.mudur, telefon(320));
    await t.s.goto(`${BASE}${SAYIM}/${id}`, { waitUntil: "networkidle" });
    await onayAcik(t.s);
    await t.s.click("[data-urun-urun] summary");
    await duzen(t.s, "Onay 320 px", "[data-bolum-onay-paneli]");
    await ekran(t.s, "4-onay-320");
    await t.baglam.close();
    await m.s.click("[data-onayla]");
    await m.s.waitForSelector("[data-onay-penceresi]");
    denetle((await ozellikOf(m.s, "[data-pencere-fark]", "data-pencere-fark")) === "0", "pencere deponun toplamındaki değişimi yazar");
    await m.s.click("[data-onay-onay]");
    await bekle(async () => (await durumOf(id)) === "onaylandi", 15_000, "onaylanmadı");
    denetle((await kasa.uygula(id)) === "uygulandi", "kasa rakamları kabul etti");
    const beklenen = ["6,4,0,0,0", "0,0,0,0,5", "4,0,3,0,0", "3,0,0,0,0", "0,1,0,0,3", "2,3,0,0,0", "2,0,0,0,0"];
    for (const [i, x] of beklenen.entries()) {
      const k = await kayit(kasa, v.depo, v.urun[i]);
      denetle(k === x, `${URUNLER[i]}: ${k} (beklenen ${x})`);
    }
    await m.s.goto(`${BASE}${SAYIM}/${id}`, { waitUntil: "networkidle" });
    denetle(await varMi(m.s, "[data-fark-listesi]"), "uygulanınca fark listesi görünür");
    await ekran(m.s, "4-uygulandi-1280");
    await m.s.goto(`${BASE}${SAYIM}`, { waitUntil: "networkidle" });
    denetle(/Shelf A: \d+ pieces? · Shelf B: \d+ pieces? · Total: \d+ pieces/.test(await metinOf(m.s, "main")), "sayımlar listesinde bölüm bölüm adet ve toplam");

    console.log("5. Türkçe mağaza (320 px)");
    const d = await oturumlu(v.tr, telefon(320));
    await d.s.goto(`${BASE}${SAYIM}/yeni`, { waitUntil: "networkidle" });
    denetle(await d.s.isChecked("[data-kapsam-secenegi='tam'] input"), "açılış sayımı bekleyen mağazada tam sayım seçili gelir");
    await d.s.click("[data-kapsam-secenegi='bolum'] input");
    await d.s.selectOption("#sayim-yer", String(v.depoTr.id));
    await d.s.click(`[data-sayilacak-bolum='${v.depoTr.bolum[0]}']`);
    await duzen(d.s, "Sayım aç 320 px", "main form", true);
    await ekran(d.s, "5-ac-tr-320");
    await d.s.click("main form button[type='submit']");
    await d.s.waitForURL(/\/sayim\/\d+$/, { timeout: 20_000 });
    const tr = belgeNo(d.s);
    await hazir(d.s);
    denetle(!(await varMi(d.s, "[data-bolum-sorusu]")) && (await ozellikOf(d.s, "[data-bolum-secici]", "data-bolum-secici")) === String(v.depoTr.bolum[0]), "tek bölüm kendiliğinden seçili");
    await birak(d.s);
    await okut(d.s, kodOf(0), 3);
    await bosKuyruk(d.s);
    await d.s.click("[data-sayim-bitir]");
    await bekle(async () => !(await d.s.isDisabled("[data-bitir-onay]")), 15_000, "Bitir açılmadı");
    denetle(!(await varMi(d.s, "[data-bos-bolumler]")), "okutulan bölüm sorulmaz");
    await d.s.click("[data-bitir-onay]");
    await bekle(async () => (await durumOf(tr)) === "kasada", 15_000, "Türkçe sayım bitmedi");
    await kasaTr.sonuc(tr);
    await d.s.goto(`${BASE}${SAYIM}/${tr}`, { waitUntil: "networkidle" });
    await onayAcik(d.s);
    denetle((await ozellikOf(d.s, "[data-onay-engeli]", "data-onay-engeli")) === "kalan" && /Bölümsüz'de kalanlar eksik mi/.test(await metinOf(d.s, "[data-onay-kutusu='kalan']")), "bütün bölümler sayılınca Bölümsüz'de kalan sorulur");
    await d.s.click("[data-yanit='eksik']");
    await duzen(d.s, "Onay (Türkçe) 320 px", "[data-bolum-onay-paneli]", true);
    await ekran(d.s, "5-onay-tr-320");
    await d.s.click("[data-onayla]");
    await d.s.click("[data-onay-onay]");
    await bekle(async () => (await durumOf(tr)) === "onaylandi", 15_000, "Türkçe sayım onaylanmadı");
    denetle((await kasaTr.uygula(tr)) === "uygulandi" && (await kayit(kasaTr, v.depoTr, v.urunTr)) === "3,0", "eksik sayılan depodan düşer");

    console.log("6. Sayım sürerken taşıma");
    await baslangic(kasa, SUBE, v.depo.id, v.tasinan, [[rafC, 5]], 0);
    await baslangic(kasa, SUBE, v.depo.id, v.ikisinde, [[rafA, 3], [rafC, 4]], 0);
    await kasa.ozet();
    const acik = (await b.belgeAc(v.p1, SUBE, { tur: "sayim", kapsam: "bolum", depo: v.depo.id, bolumler: [rafA, rafB] }, db)).id;
    const tasimaAc = async (s: Sayfa, sorgu: string) => {
      await s.goto(`${BASE}${TASIMA}?${sorgu}`, { waitUntil: "networkidle" });
      await s.waitForSelector("[data-bolumler-arasi][data-hazir]", { timeout: 20_000 });
    };
    const kapaliYerler = (s: Sayfa, yer: string) => s.evaluate((y) => [...document.querySelectorAll(`[data-tasima-yeri='${y}'] option:disabled`)].map((o) => o.textContent!.trim()).join("|"), yer);
    const tara = async (s: Sayfa, kod: string) => {
      await birak(s);
      await s.keyboard.type(kod, { delay: 5 });
      await s.keyboard.press("Enter");
    };
    const seciliAdet = (s: Sayfa, urun: number, n: number) => s.waitForSelector(`[data-tasima-urunu='${urun}'][data-secili='${n}']`, { timeout: 10_000 });
    await tasimaAc(m.s, `depo=${v.depo.id}`);
    denetle(/A section count is open/.test(await metinOf(m.s, "[data-acik-sayim]")) && (await ozellikOf(m.s, "[data-acik-sayima-git]", "href")) === `${SAYIM}/${acik}`, "bölüm sayımı şeridi ve sayımın bağlantısı");
    denetle((await kapaliYerler(m.s, "nereye")) === "No section|Shelf A (in the count)|Shelf B (in the count)", `sayılan bölümler ve Bölümsüz seçilemez (${await kapaliYerler(m.s, "nereye")})`);
    await duzen(m.s, "Sayım sürerken taşıma 1280 px", "[data-bolumler-arasi]");
    await ekran(m.s, "6-tasima-1280");
    const CK = `depo=${v.depo.id}&kaynak=${rafC}&hedef=${kafes}`;
    await tasimaAc(m.s, CK);
    for (let i = 1; i <= 3; i++) {
      await tara(m.s, kodOf(10));
      await seciliAdet(m.s, v.tasinan, i);
    }
    const tasi = async () => {
      await m.s.click("[data-tasi]");
      await m.s.waitForSelector("[data-tasima-bilgisi]", { timeout: 15_000 });
    };
    await tasi();
    denetle((await kayit(kasa, v.depo, v.tasinan)) === "0,0,2,3,0", "sayımda olmayan iki bölüm arasında taşındı");
    await m.s.click("[data-tasimayi-geri-al]:not([disabled])");
    await bekle(async () => (await kayit(kasa, v.depo, v.tasinan)) === "0,0,5,0,0", 15_000, "sayım sürerken geri alma");
    await tasimaAc(m.s, CK);
    for (let i = 1; i <= 3; i++) {
      await tara(m.s, kodOf(10));
      await seciliAdet(m.s, v.tasinan, i);
    }
    await tara(m.s, kodOf(11));
    await seciliAdet(m.s, v.ikisinde, 1);
    await tasi();
    denetle((await kayit(kasa, v.depo, v.tasinan)) === "0,0,2,3,0" && (await kayit(kasa, v.depo, v.ikisinde)) === "3,0,3,1,0", "geri alınan yeniden taşındı");
    // Okumayı yalnız odaktaki kutuya yazan okuyucu: Nereden değişince ve adet elle yazılıp taşınınca imleç kutuya döner
    const dize = async (kod: string) => {
      await m.s.keyboard.insertText(kod);
      await m.s.keyboard.press("Enter");
    };
    await tasimaAc(m.s, `depo=${v.depo.id}&hedef=${rafC}`);
    await m.s.selectOption("[data-tasima-yeri='nereden']", String(kafes));
    await m.s.waitForSelector(`[data-tasima-urunu='${v.tasinan}']`, { timeout: 15_000 });
    await dize(kodOf(10));
    await seciliAdet(m.s, v.tasinan, 1);
    denetle(true, "Nereden değişince dize biçimindeki okutma kaybolmaz");
    await m.s.fill(`[data-tasima-urunu='${v.tasinan}'] [data-tasima-adedi]`, "0");
    // Liste gelirken dokunulan düğmeden odak döner, açılan seçici kapanmaz, klavyeyle seçen kişi seçicide kalır
    const odakta = () =>
      m.s.evaluate(() => {
        const a = document.activeElement;
        return a?.matches("[data-barkod-kutusu]") ? "kutu" : (a?.getAttribute("data-tasima-yeri") ?? a?.tagName ?? null);
      });
    await tasimaAc(m.s, CK);
    await m.s.click("[data-barkod-kutusu]");
    await m.s.click("h1");
    await bekle(async () => (await odakta()) === "kutu", 2_000, "boş yere dokununca odak kutuya dönmedi");
    denetle(true, "boş yere dokununca odak kutuya döner");
    const [solu, ortasi] = await m.s.evaluate(() => {
      const r = document.querySelector("h1")!.getBoundingClientRect();
      return [r.left, r.top + r.height / 2];
    });
    await m.s.mouse.move(solu + 2, ortasi);
    await m.s.mouse.down();
    await new Promise((r) => setTimeout(r, 60));
    await m.s.mouse.move(solu + 120, ortasi, { steps: 8 });
    await m.s.mouse.up();
    await new Promise((r) => setTimeout(r, 100));
    const secili = await m.s.evaluate(() => getSelection()!.toString());
    denetle(secili.length > 3, `fareyle yazı seçilebilir (${secili})`);
    for (const [ad, ilk, sonra, beklenen] of [
      ["düğmeye dokunuldu", () => m.s.click("h1"), () => m.s.click("[data-kip-sec='bir']"), "kutu"],
      ["Nereye açıldı", () => m.s.click("h1"), () => m.s.click("[data-tasima-yeri='nereye']"), "nereye"],
      ["klavyeyle seçildi", () => m.s.keyboard.press("Shift"), () => m.s.focus("[data-tasima-yeri='nereden']"), "nereden"],
    ] as const) {
      await tasimaAc(m.s, `depo=${v.depo.id}&hedef=${rafC}`);
      await m.s.route("**/*", async (r) => {
        if (r.request().method() === "POST") await new Promise((ok) => setTimeout(ok, 800));
        await r.continue();
      });
      await ilk();
      await m.s.selectOption("[data-tasima-yeri='nereden']", String(kafes));
      await sonra();
      const gelmedi = !(await varMi(m.s, `[data-tasima-urunu='${v.tasinan}']`));
      await m.s.waitForSelector(`[data-tasima-urunu='${v.tasinan}']`, { timeout: 15_000 });
      await new Promise((r) => setTimeout(r, 200));
      const [son, acik] = [await odakta(), await m.s.evaluate(() => !!document.querySelector("[data-tasima-yeri='nereye']:open"))];
      denetle(gelmedi && son === beklenen && acik === (beklenen === "nereye"), `liste gelirken ${ad}: odak ${son}${acik ? ", seçici açık" : ""}`);
      await m.s.unroute("**/*");
      if (acik) await m.s.keyboard.press("Escape");
    }
    await tasimaAc(m.s, `depo=${v.depo.id}&hedef=${rafC}`);
    await m.s.focus("[data-tasima-yeri='nereden']");
    for (let i = 0; i < 2; i++) {
      await m.s.keyboard.press("ArrowDown");
      await m.s.waitForSelector("[data-barkod-kutusu]", { timeout: 5_000 });
      await new Promise((r) => setTimeout(r, 200));
    }
    denetle((await odakta()) === "nereden", "Nereden klavyeyle seçilirken seçicide kalınır, okutma kutusu yeni açılınca da");
    await tasimaAc(m.s, `depo=${v.depo.id}&hedef=${rafC}`);
    await m.s.selectOption("[data-tasima-yeri='nereden']", String(kafes));
    await m.s.waitForSelector(`[data-tasima-urunu='${v.tasinan}']`, { timeout: 15_000 });
    await m.s.fill(`[data-tasima-urunu='${v.tasinan}'] [data-tasima-adedi]`, "2");
    await tasi();
    await m.s.waitForSelector("[data-tasimayi-geri-al]:not([disabled])", { timeout: 15_000 });
    await dize(kodOf(10));
    await seciliAdet(m.s, v.tasinan, 1);
    denetle((await kayit(kasa, v.depo, v.tasinan)) === "0,0,4,1,0", "adet elle yazılıp taşınınca da sıradaki okutma kaybolmaz");
    await m.s.fill(`[data-tasima-urunu='${v.tasinan}'] [data-tasima-adedi]`, "0");
    await tasimaAc(m.s, CK);
    for (let i = 1; i <= 2; i++) {
      await tara(m.s, kodOf(10));
      await seciliAdet(m.s, v.tasinan, i);
    }
    await tasi();
    denetle((await kayit(kasa, v.depo, v.tasinan)) === "0,0,2,3,0", "taşınanlar yerine döndü");
    // Sayan kişi: bugünkü cümle, hangi yerin sayıldığı yazmaz, yapılan taşıma da görünmez
    for (const width of [320, 390]) {
      const p = await oturumlu(v.p1, telefon(width));
      await tasimaAc(p.s, CK);
      denetle(/A count is open: move stock after the count/.test(await metinOf(p.s, "[data-acik-sayim]")) && !/in the count/.test(await metinOf(p.s, "[data-bolumler-arasi]")), `sayan kişi (${width} px): hangi bölümlerin sayıldığı yazmaz`);
      denetle(!(await varMi(p.s, "[data-tasima-urunu]")) && !(await varMi(p.s, "[data-gecmis-tasima]")), `sayan kişi (${width} px): ürün ve taşıma görünmez`);
      await duzen(p.s, `Sayan kişinin taşıma ekranı ${width} px`, "[data-bolumler-arasi]");
      await ekran(p.s, `6-tasima-sayan-${width}`);
      await p.baglam.close();
    }
    // Seçiliyken sayıma eklenen bölüm: ret, seçim silinir; malın gittiği bölüm de sayıma eklenir ve orada sayılır
    const h = await oturumlu(v.mudur, telefon(320));
    await tasimaAc(h.s, CK);
    for (let i = 1; i <= 2; i++) {
      await tara(h.s, kodOf(10));
      await seciliAdet(h.s, v.tasinan, i);
    }
    // Sayım boyunca açık duran, hiçbir şeye dokunulmayan ikinci sekme
    const eski = await oturumlu(v.mudur, telefon(320));
    await tasimaAc(eski.s, CK);
    await tara(eski.s, kodOf(11));
    await seciliAdet(eski.s, v.ikisinde, 1);
    await bs.sayimBolumleriniYaz(v.p1, acik, { ekle: [rafC] }, db);
    await h.s.click("[data-tasi]");
    await h.s.waitForSelector("[data-tasima-hatasi]", { timeout: 15_000 });
    denetle(/Selection cleared. If the goods are still in the old place, scan them again after the count/.test(await metinOf(h.s, "[data-tasima-hatasi]")), "seçim silindi, nedeni yazar");
    await bekle(async () => (await kapaliYerler(h.s, "nereden")).includes("Shelf C (in the count)"), 15_000, "eklenen bölüm kapanmadı");
    denetle(!(await varMi(h.s, "[data-tasima-urunu][data-secili]")) && (await kayit(kasa, v.depo, v.tasinan)) === "0,0,2,3,0", "mal yerinde");
    await duzen(h.s, "Reddedilen taşıma 320 px", "[data-bolumler-arasi]");
    await ekran(h.s, "6-tasima-ret-320");
    await h.s.reload({ waitUntil: "networkidle" });
    await h.s.waitForSelector("[data-bolumler-arasi][data-hazir]", { timeout: 20_000 });
    denetle(!(await varMi(h.s, "[data-secim-taslagi]")), "sayfa yenilenince eski seçim önerilmez");
    await h.baglam.close();
    await bs.sayimBolumleriniYaz(v.p1, acik, { ekle: [kafes] }, db);
    const an = new Date().toISOString();
    const satir = (urunId: number, bolumId: number, adet: number) => ({ id: randomUUID(), zaman: an, adet, urunId, bolumId });
    // Kalan 2 de elle kafese taşınmış: rafC boş, kafeste 5
    await b.okutmalariYaz(v.p1, acik, { cihaz: "telefon-otieno-6", cihazAdi: "Zebra 1", gonderim: an, olaylar: [satir(v.tasinan, kafes, 5), satir(v.ikisinde, rafA, 3), satir(v.ikisinde, rafC, 3), satir(v.ikisinde, kafes, 1)] }, db);
    await b.sayimiBitir(v.p1, acik, db).catch(async () => {
      await bs.sayimBolumleriniYaz(v.p1, acik, { durumlar: [{ id: rafB, durum: "sayilmadi" }] }, db);
      return b.sayimiBitir(v.p1, acik, db);
    });
    await kasa.sonuc(acik);
    await m.s.goto(`${BASE}${SAYIM}/${acik}`, { waitUntil: "networkidle" });
    await onayAcik(m.s);
    // Rafta bulunamayan 2 kafeste sayıldı: sıfırlanır, toplam 5 kalır
    for (const yanit of ["sifirla", "eksik"]) if (await varMi(m.s, `[data-yanit='${yanit}']`)) await m.s.click(`[data-yanit='${yanit}']`);
    for (const ad of ["baska", "bilinmeyen", "disarida", "azalan"]) if (await varMi(m.s, `[data-onay-isareti='${ad}']`)) await m.s.check(`[data-onay-isareti='${ad}']`);
    denetle(!(await m.s.isDisabled("[data-onayla]")), "taşımalı sayım onaylanabilir");
    await ekran(m.s, "6-onay-1280");
    await m.s.click("[data-onayla]");
    await m.s.click("[data-onay-onay]");
    await bekle(async () => (await durumOf(acik)) === "onaylandi", 15_000, "taşımalı sayım onaylanmadı");
    denetle((await kasa.uygula(acik)) === "uygulandi", "kasa taşımalı sayımı uyguladı");
    denetle((await kayit(kasa, v.depo, v.tasinan)) === "0,0,0,5,0" && (await kayit(kasa, v.depo, v.ikisinde)) === "3,0,3,1,0", `toplamlar değişmedi (${await kayit(kasa, v.depo, v.tasinan)} · ${await kayit(kasa, v.depo, v.ikisinde)})`);
    const soz = await rafSozleri(db, SUBE, v.depo.id, [v.tasinan, v.ikisinde]);
    const adlar = (u: number) => (soz.get(u)?.raflar ?? []).map((x) => x.ad).sort().join("|");
    denetle(adlar(v.tasinan) === "Cage left wall by the loading door" && adlar(v.ikisinde) === "Cage left wall by the loading door|Shelf A|Shelf C", `ürünlerin yeri bölümlerin son hali (${adlar(v.tasinan)}; ${adlar(v.ikisinde)})`);
    await tasimaAc(m.s, CK);
    denetle(!(await varMi(m.s, "[data-acik-sayim]")) && (await kapaliYerler(m.s, "nereden")) === "", "sayım bitince bütün yerler açılır");
    await eski.s.click("[data-tasi]");
    await eski.s.waitForSelector("[data-tasima-hatasi]", { timeout: 15_000 });
    denetle(/counted in the meantime. Selection cleared. If the goods are still in the old place, scan them again/.test(await metinOf(eski.s, "[data-tasima-hatasi]")), "sayımdan sonra gönderilen eski seçim reddedilir, nedeni yazar");
    denetle(!(await varMi(eski.s, "[data-tasima-urunu][data-secili]")) && (await kayit(kasa, v.depo, v.ikisinde)) === "3,0,3,1,0", "sayılan mal ikinci kez taşınmadı");
    await duzen(eski.s, "Sayımdan sonra reddedilen taşıma 320 px", "[data-bolumler-arasi]");
    await ekran(eski.s, "6-tasima-sayildi-320");
    await eski.baglam.close();
    const trAcik = (await b.belgeAc(v.tr, SUBE_TR, { tur: "sayim", kapsam: "bolum", depo: v.depoTr.id, bolumler: v.depoTr.bolum }, db)).id;
    await tasimaAc(d.s, `depo=${v.depoTr.id}`);
    denetle(/Bölüm sayımı sürüyor/.test(await metinOf(d.s, "[data-acik-sayim]")) && (await kapaliYerler(d.s, "nereye")) === "Bölümsüz|Giriş rafı (sayımda)", "Türkçe şerit ve kapalı yerler");
    await duzen(d.s, "Sayım sürerken taşıma (Türkçe) 320 px", "[data-bolumler-arasi]", true);
    await ekran(d.s, "6-tasima-tr-320");
    await b.belgeyiIptalEt(v.tr, trAcik, "e2e", db);
    await d.s.click("[data-sayimi-yenile]");
    await bekle(async () => !(await varMi(d.s, "[data-acik-sayim]")) && (await kapaliYerler(d.s, "nereye")) === "Bölümsüz", 15_000, "Yenile kapalı yerleri açmadı");
    denetle(true, "sayım bitince Yenile yerleri açar");

    console.log("7. Tam sayım sürerken gelen mal");
    const dk = (n: number) => new Date(Date.now() - n * 60_000).toISOString();
    /** Belge açılır, okutmalar telefonun anlarıyla yazılır: [ürün, adet, bölüm, kaç dakika önce] */
    const tamOkut = async (kim: Kisi, belge: number, l: [number, number, number | null, number][]) =>
      b.okutmalariYaz(kim, belge, { cihaz: `telefon-${kim.name.toLowerCase()}-7`, cihazAdi: "Zebra 1", gonderim: new Date().toISOString(), olaylar: l.map(([urunId, adet, bolumId, once]) => ({ id: randomUUID(), zaman: dk(once), adet, urunId, bolumId })) }, db);
    /** Sayım açılalı 40 dakika oldu: soldaki raf sayıldı, sağdaki rafa mal geldi, sonra o raf sayıldı */
    const tamSayim = async (k: ZamanliKasa, sube: string, say: Kisi, onaylayan: Kisi, depo: { id: number; bolum: number[] }, urunler: { urun: number; bolumlu: boolean; mal: boolean }[]) => {
      const [sol, sag] = depo.bolum;
      const belge = (await b.belgeAc(say, sube, { tur: "sayim", kapsam: "tam", depo: depo.id }, db)).id;
      await sql`UPDATE magaza_stok_belgeleri SET acildi_at = ${dk(40)} WHERE id = ${belge}`;
      await tamOkut(say, belge, urunler.map((x) => [x.urun, 3, sol, 30]));
      const gelen = urunler.filter((x) => x.mal);
      const mal = (await b.belgeAc(onaylayan, sube, { tur: "mal_kabul", kaynakTur: "duzeltme", depo: depo.id, not: "e2e" }, db)).id;
      await b.okutmalariYaz(onaylayan, mal, { cihaz: "telefon-mal-7", cihazAdi: "Zebra 2", gonderim: new Date().toISOString(), olaylar: gelen.map((x) => ({ id: randomUUID(), zaman: dk(20), adet: 5, urunId: x.urun, bolumId: x.bolumlu ? sag : null })) }, db);
      await b.belgeyiTamamla(onaylayan, mal, db, null, null, gelen.filter((x) => !x.bolumlu).map((x) => x.urun));
      await sql`UPDATE magaza_stok_belgeleri SET onaylandi_at = ${dk(20)} WHERE id = ${mal}`;
      denetle((await k.uygula(mal)) === "uygulandi", "sayım sürerken gelen mal kasada");
      await tamOkut(say, belge, urunler.map((x) => [x.urun, x.mal ? 9 : 4, sag, 10]));
      return { belge, mal };
    };
    for (const u of v.tam) await baslangic(kasa, SUBE, v.tamDepo.id, u, [[v.tamDepo.bolum[0], 3], [v.tamDepo.bolum[1], 4]], 0);
    await baslangic(kasaTr, SUBE_TR, v.tamDepoTr.id, v.tamTr, [[v.tamDepoTr.bolum[0], 3], [v.tamDepoTr.bolum[1], 4]], 0);
    await kasa.ozet();
    await kasaTr.ozet();
    const [dogru, karisan, sakin] = v.tam;
    const { belge: tam } = await tamSayim(kasa, SUBE, v.p1, v.mudur, v.tamDepo, [{ urun: dogru, bolumlu: true, mal: true }, { urun: karisan, bolumlu: false, mal: true }, { urun: sakin, bolumlu: true, mal: false }]);
    await b.sayimiBitir(v.p1, tam, db);
    await kasa.sonuc(tam);
    // Sayan kişi: hareket ve rakam görünmez
    const sayan = await oturumlu(v.p1, telefon(320));
    await sayan.s.goto(`${BASE}${SAYIM}/${tam}`, { waitUntil: "networkidle" });
    await sayan.s.waitForSelector("[data-sayim-durumu]", { timeout: 20_000 });
    denetle(!/left out|Moved while counting|karisik/.test(await sayan.s.evaluate(() => document.documentElement.innerHTML)), "sayan kişiye hareket yazmaz");
    await sayan.baglam.close();
    await m.s.goto(`${BASE}${SAYIM}/${tam}`, { waitUntil: "networkidle" });
    await m.s.waitForSelector("[data-onay-noktalari]", { timeout: 20_000 });
    const satirOf = (s: Sayfa, urun: number) => s.evaluate((u) => [...(document.querySelector(`[data-fark-tablosu] [data-fark-satiri='${u}']`)?.querySelectorAll("td") ?? [])].map((x) => x.textContent!.trim()), urun);
    const dogruSatir = (await satirOf(m.s, dogru)).join("|");
    denetle(/12\|12\|0/.test(dogruSatir), `gelen malla tutan ürün: sayılan 12, beklenen 12, fark 0 (${dogruSatir})`);
    denetle((await ozellikOf(m.s, "[data-onay-noktasi='karisik']", "data-onay-noktasi")) === "karisik" && /while 1 product was being counted/.test(await metinOf(m.s, "[data-onay-noktasi='karisik']")), `yalnız bir ürün dışarıda kalır (${await metinOf(m.s, "[data-onay-noktasi='karisik']")})`);
    denetle(await m.s.isDisabled("[data-onayla]"), "işaretlenmeden Onayla kapalı");
    await duzen(m.s, "Tam sayımın onayı 1280 px", "main");
    await ekran(m.s, "7-onay-1280");
    const t7 = await oturumlu(v.mudur, telefon(320));
    await t7.s.goto(`${BASE}${SAYIM}/${tam}`, { waitUntil: "networkidle" });
    await t7.s.waitForSelector("[data-onay-noktalari]", { timeout: 20_000 });
    await duzen(t7.s, "Tam sayımın onayı 320 px", "[data-onay-noktalari]");
    await ekran(t7.s, "7-onay-320");
    await t7.baglam.close();
    await m.s.click("[data-onay-noktasi='karisik'] a");
    await m.s.waitForSelector("[data-fark-tablosu]");
    await bekle(async () => /suzgec=karisik/.test(m.s.url()), 10_000, "süzgeç açılmadı");
    const suzulen = await m.s.evaluate(() => [...document.querySelectorAll("[data-fark-tablosu] [data-fark-satiri]")].map((x) => x.getAttribute("data-fark-satiri")).join());
    denetle(suzulen === String(karisan), `bağlantı yalnız o ürünü gösterir (${suzulen})`);
    denetle(/—/.test((await satirOf(m.s, karisan)).join("|")), "dışarıda kalanın farkı yazmaz");
    await ekran(m.s, "7-suzgec-1280");
    await m.s.click("[data-onay-isareti='karisik']");
    for (const ad of ["azalan", "bilinmeyen"]) if (await varMi(m.s, `[data-onay-isareti='${ad}']`)) await m.s.check(`[data-onay-isareti='${ad}']`);
    denetle(!(await m.s.isDisabled("[data-onayla]")), "işaretlenince Onayla açılır");
    await m.s.click("[data-onayla]");
    await m.s.click("[data-onay-onay]");
    await bekle(async () => (await durumOf(tam)) === "onaylandi", 15_000, "tam sayım onaylanmadı");
    denetle((await kasa.uygula(tam)) === "uygulandi", "kasa tam sayımı uyguladı");
    for (const [u, x, ad] of [[dogru, "3,9,0", "kaydı doğru olan"], [karisan, "3,4,5", "dışarıda kalan"], [sakin, "3,4,0", "hareketsiz"]] as const) {
      const k7 = await kayit(kasa, v.tamDepo, u);
      denetle(k7 === x, `${ad} ürün: ${k7} (beklenen ${x})`);
    }

    // Türkçe mağaza: ekran açıkken malın belgesi geri çekilir, onay sayımı bir kez kasaya geri yollar
    const trBelge = await tamSayim(kasaTr, SUBE_TR, v.tr, v.tr, v.tamDepoTr, [{ urun: v.tamTr, bolumlu: false, mal: true }]);
    // İkinci mal kasaya henüz ulaşmadı: geri çekilebilir
    const bekleyenMal = (await b.belgeAc(v.tr, SUBE_TR, { tur: "mal_kabul", kaynakTur: "duzeltme", depo: v.tamDepoTr.id, not: "e2e" }, db)).id;
    await b.okutmalariYaz(v.tr, bekleyenMal, { cihaz: "telefon-mal-8", cihazAdi: "Zebra 2", gonderim: new Date().toISOString(), olaylar: [{ id: randomUUID(), zaman: dk(15), adet: 2, urunId: v.tamTr, bolumId: null }] }, db);
    await b.belgeyiTamamla(v.tr, bekleyenMal, db, null, null, [v.tamTr]);
    await sql`UPDATE magaza_stok_belgeleri SET onaylandi_at = ${dk(15)} WHERE id = ${bekleyenMal}`;
    await b.sayimiBitir(v.tr, trBelge.belge, db);
    await kasaTr.sonuc(trBelge.belge);
    const g = await oturumlu(v.tr, telefon(390));
    const trAc = async () => {
      await g.s.goto(`${BASE}${SAYIM}/${trBelge.belge}`, { waitUntil: "networkidle" });
      await g.s.waitForSelector("[data-onay-isareti='karisik']", { timeout: 20_000 });
    };
    await trAc();
    denetle(/sayım/i.test(await metinOf(g.s, "[data-onay-noktasi='karisik']")), `Türkçe nokta (${await metinOf(g.s, "[data-onay-noktasi='karisik']")})`);
    await duzen(g.s, "Tam sayımın onayı (Türkçe) 390 px", "[data-onay-noktalari]", true);
    await ekran(g.s, "7-onay-tr-390");
    const isaretle = async () => {
      for (const ad of ["karisik", "azalan", "bilinmeyen"]) if (await varMi(g.s, `[data-onay-isareti='${ad}']`)) await g.s.check(`[data-onay-isareti='${ad}']`);
      await g.s.click("[data-onayla]");
      await g.s.click("[data-onay-onay]");
    };
    await b.belgeyiGeriCek(v.tr, bekleyenMal, "e2e", db);
    await isaretle();
    await bekle(async () => (await durumOf(trBelge.belge)) === "kasada", 15_000, "sayım kasaya dönmedi");
    await bekle(async () => /yeniden kasaya gitti/.test(await metinOf(g.s, "body")), 15_000, "neden kasaya gittiği yazmadı");
    await ekran(g.s, "7-kasaya-dondu-tr-390");
    denetle(!(await varMi(g.s, "[data-onay-onay]")) && /Yeniden yükle/.test(await metinOf(g.s, "[role=dialog],dialog[open]")), "geri çekilen malda sayım kasaya döner, nedeni yazar, pencere yeniden yüklemeyi sunar");
    // Geri çekmeyle aynı 5 saniyede gelen yanıt o belgeyi görmemiş sayılır (AYNI_ANDA): kasa daha geç yanıtlar
    await new Promise((r) => setTimeout(r, 5_500));
    await kasaTr.sonuc(trBelge.belge);
    await trAc();
    await isaretle();
    await bekle(async () => (await durumOf(trBelge.belge)) === "onaylandi", 15_000, "ikinci onay geçmedi");
    denetle((await kasaTr.uygula(trBelge.belge)) === "uygulandi" && (await kayit(kasaTr, v.tamDepoTr, v.tamTr)) === "3,4,5", `ikinci onay geçer, stok değişmez (${await kayit(kasaTr, v.tamDepoTr, v.tamTr)})`);
    await g.baglam.close();

    console.log("8. Okutulduktan sonra tamamlanan belge");
    type Belge8 = Parameters<typeof b.belgeAc>[2];
    /** Açık belge, malı `once` dakika önce okutulmuş; belge ondan da önce açılmış */
    const acik8 = async (kim: Kisi, ac: Belge8, l: [number, number, number | null][], once: number) => {
      const belge = (await b.belgeAc(kim, kim.branchId, ac, db)).id;
      await sql`UPDATE magaza_stok_belgeleri SET acildi_at = ${dk(once + 5)} WHERE id = ${belge}`;
      await tamOkut(kim, belge, l.map(([u, n, x]) => [u, n, x, once]));
      return belge;
    };
    const say8 = async (kim: Kisi, ac: Belge8, l: [number, number, number | null][], once: number) => {
      const belge = await acik8(kim, ac, l, once);
      await b.sayimiBitir(kim, belge, db);
      return belge;
    };
    const tamamla8 = async (kim: Kisi, belge: number, k: ZamanliKasa, urunler: number[]) => {
      await b.belgeyiTamamla(kim, belge, db, null, null, urunler);
      denetle((await k.uygula(belge)) === "uygulandi", "sayımdan sonra tamamlanan belge kasada");
    };
    const ac8 = async (kim: Kisi, o: Record<string, unknown>, sayim: number) => {
      const x = await oturumlu(kim, o);
      await x.s.goto(`${BASE}${SAYIM}/${sayim}`, { waitUntil: "networkidle" });
      await x.s.waitForSelector("[data-onay-kutusu='sonraki']", { timeout: 20_000 });
      return x;
    };
    const konum = (s: Sayfa, q: string) => s.evaluate((x) => document.querySelector(x)!.getBoundingClientRect().top + scrollY, q);
    const onayla8 = async (s: Sayfa, sayim: number, k: ZamanliKasa) => {
      for (const y of ["sifirla", "eksik"]) if (await varMi(s, `[data-yanit='${y}']`)) await s.click(`[data-yanit='${y}']`);
      for (const ad of ["baska", "bilinmeyen", "disarida", "azalan", "artan"]) if (await varMi(s, `[data-onay-isareti='${ad}']`)) await s.check(`[data-onay-isareti='${ad}']`);
      denetle(!(await s.isDisabled("[data-onayla]")), `yanıtlanınca Onayla açılır (${await metinOf(s, "[data-onay-engeli]")})`);
      await s.click("[data-onayla]");
      await s.click("[data-onay-onay]");
      await bekle(async () => (await durumOf(sayim)) === "onaylandi", 15_000, "bölüm sayımı onaylanmadı");
      denetle((await k.uygula(sayim)) === "uygulandi", "kasa sayımı uyguladı");
    };
    const [havlu, kupa, tepsi] = v.gec;
    const [reyon1, reyon2] = v.reyon;
    await sql`INSERT INTO magaza_stok_bolum_hareketleri (branch_id, bolum_id, urun_id, islem_id, miktar, an) VALUES (${SUBE}, ${reyon1}, ${kupa}, ${randomUUID()}, 6, ${dk(120)}), (${SUBE}, ${reyon1}, ${tepsi}, ${randomUUID()}, 3, ${dk(120)})`;
    kasa.oyna(null, havlu, Date.now() - 120 * 60_000, 48);
    kasa.oyna(null, kupa, Date.now() - 120 * 60_000, 6);
    kasa.oyna(null, tepsi, Date.now() - 120 * 60_000, 3);
    await kasa.ozet();
    // 18 havlu depoya gitti, rafta 30 sayıldı; kupanın 4'ü sayımdan sonra geldi. 4 tepsi geldi ve sayılmadan yine depoya gitti.
    // Belgelerin hepsi sayım bittikten sonra tamamlandı
    const eskiKabul = await acik8(v.mudur, { tur: "mal_kabul", kaynakTur: "duzeltme", not: "e2e" } as Belge8, [[havlu, 2, null]], 45);
    const giden = await acik8(v.mudur, { tur: "transfer", hedefDepo: v.depo.id } as Belge8, [[havlu, 18, null], [tepsi, 4, reyon1]], 40);
    const gecen8 = await acik8(v.mudur, { tur: "mal_kabul", kaynakTur: "duzeltme", not: "e2e" } as Belge8, [[tepsi, 4, reyon1]], 42);
    const gelen8 = await acik8(v.mudur, { tur: "mal_kabul", kaynakTur: "duzeltme", not: "e2e" } as Belge8, [[kupa, 4, reyon1]], 38);
    const sayim8 = await say8(v.p1, { tur: "sayim", kapsam: "bolum", bolumler: [reyon1, reyon2] } as Belge8, [[havlu, 20, reyon1], [havlu, 10, reyon2], [kupa, 6, reyon1], [tepsi, 3, reyon1]], 30);
    await tamamla8(v.mudur, gecen8, kasa, [tepsi]);
    await tamamla8(v.mudur, giden, kasa, [havlu, tepsi]);
    await tamamla8(v.mudur, gelen8, kasa, [kupa]);
    await kasa.sonuc(sayim8);
    const k8 = await ac8(v.mudur, telefon(320), sayim8);
    await duzen(k8.s, "Belge soruları 320 px", "[data-bolum-onay-paneli]");
    await ekran(k8.s, "8-soru-320");
    await k8.baglam.close();
    const o8 = await ac8(v.mudur, BILGISAYAR, sayim8);
    denetle((await konum(o8.s, "[data-onay-kutusu='sonraki']")) < (await konum(o8.s, "[data-bolum-toplamlari]")), "sorular toplamlardan önce");
    denetle((await o8.s.$$("[data-belge-yaniti]")).length === 6 && !(await varMi(o8.s, "[data-belge-yaniti]:checked")), "üç belge, seçili gelen yanıt yok");
    const ipucu8 = (belge: number) => metinOf(o8.s, `[data-sonraki-belge='${belge}']`).then((x) => /Choose this too if they arrived and left again before we counted/.test(x));
    denetle((await ipucu8(gecen8)) && !(await ipucu8(gelen8)) && !(await ipucu8(giden)), "gelip yine çıkan malın ipucu yalnız çıkanı da sorulan üründe");
    const gecenMetni = await metinOf(o8.s, `[data-sonraki-belge='${gecen8}']`);
    denetle(/If Yes, the result depends on this product's other document/.test(gecenMetni) && !/count this product again/.test(gecenMetni), "öbür belge yanıtlanmadan baştan sayın denmez");
    denetle(/counted 30, left 18\. Yes leaves 30 in total, No leaves 12 in total/.test(await metinOf(o8.s, "[data-onay-kutusu='sonraki']")), "yanıtların bırakacağı adet seçmeden yazar");
    denetle((await o8.s.isDisabled("[data-onayla]")) && (await ozellikOf(o8.s, "[data-onay-engeli]", "data-onay-engeli")) === "yanitlayin", "yanıtsızken Onayla kapalı, nedeni yazar");
    await duzen(o8.s, "Belge soruları 1280 px", "[data-bolum-onay-paneli]");
    await ekran(o8.s, "8-soru-1280");
    await belgeyiYanitla(o8.s, giden, "evet");
    await belgeyiYanitla(o8.s, gecen8, "evet");
    await belgeyiYanitla(o8.s, gelen8, "hayir");
    await ekran(o8.s, "8-yanitli-1280");
    await onayla8(o8.s, sayim8, kasa);
    denetle(kasa.stok(null, havlu) === 30 && kasa.stok(null, kupa) === 10 && kasa.stok(null, tepsi) === 3, `doğru stok kaldı (${kasa.stok(null, havlu)} · ${kasa.stok(null, kupa)} · ${kasa.stok(null, tepsi)})`);
    // Sayımdan önce açılmış, unutulmuş mal kabul
    for (const [kim, o, ad, alan] of [[v.mudur, BILGISAYAR, "1280", "[role=dialog],dialog[open]"], [v.p1, telefon(320), "320", "[role=dialog],dialog[open]"]] as const) {
      const x = await oturumlu(kim, o);
      await x.s.goto(`${BASE}/panel/magaza/mal-kabul/${eskiKabul}`, { waitUntil: "networkidle" });
      await x.s.click("[data-fis-tamamla]");
      await x.s.waitForSelector("[data-sayildi-uyarisi='giris']", { timeout: 20_000 });
      denetle(new RegExp(`counted after.*Count #${sayim8}\\).*stock twice`).test(await metinOf(x.s, "[data-sayildi-uyarisi]")), `Tamamla penceresi (${ad} px): sayılan mal iki kez girebilir (${await metinOf(x.s, "[data-sayildi-uyarisi]")})`);
      await duzen(x.s, `Sayılmış malın uyarısı ${ad} px`, alan);
      await ekran(x.s, `8-tamamla-${ad}`);
      await x.baglam.close();
    }
    await o8.baglam.close();

    // Türkçe mağaza: depoda sayılan 5 malın kabulü sonra tamamlanır, mal sayılanların içindedir
    await kasaTr.ozet();
    const [uzunRaf, kisaRaf] = v.gecDepoTr.bolum;
    const eskiTr = await acik8(v.tr, { tur: "transfer", hedefDepo: v.gecDepoTr.id } as Belge8, [[v.gecTr, 1, null]], 45);
    const gelenTr = await acik8(v.tr, { tur: "mal_kabul", kaynakTur: "duzeltme", not: "e2e", depo: v.gecDepoTr.id } as Belge8, [[v.gecTr, 5, uzunRaf]], 40);
    const sayimTr = await say8(v.tr, { tur: "sayim", kapsam: "bolum", depo: v.gecDepoTr.id, bolumler: [uzunRaf] } as Belge8, [[v.gecTr, 5, uzunRaf]], 30);
    await tamamla8(v.tr, gelenTr, kasaTr, [v.gecTr]);
    await kasaTr.sonuc(sayimTr);
    const n8 = await ac8(v.tr, telefon(320), sayimTr);
    await duzen(n8.s, "Belge sorusu (Türkçe) 320 px", "[data-bolum-onay-paneli]", true);
    await ekran(n8.s, "8-soru-tr-320");
    await n8.baglam.close();
    const t8 = await ac8(v.tr, telefon(390), sayimTr);
    denetle(/sayılan 5, gelen 5\. Evet derseniz toplam 5, Hayır derseniz toplam 10 kalır/.test(await metinOf(t8.s, "[data-onay-kutusu='sonraki']")), "Türkçe soru ve adetler");
    await belgeyiYanitla(t8.s, gelenTr, "evet");
    await duzen(t8.s, "Yanıtlanmış soru (Türkçe) 390 px", "[data-bolum-onay-paneli]", true);
    await ekran(t8.s, "8-yanitli-tr-390");
    await onayla8(t8.s, sayimTr, kasaTr);
    denetle((await kayit(kasaTr, { id: v.gecDepoTr.id, bolum: [uzunRaf, kisaRaf] }, v.gecTr)) === "5,0,0", `depoda 5 kaldı, hepsi kendi rafında (${await kayit(kasaTr, { id: v.gecDepoTr.id, bolum: [uzunRaf, kisaRaf] }, v.gecTr)})`);
    await t8.s.goto(`${BASE}/panel/magaza/depo-transferi/${eskiTr}`, { waitUntil: "networkidle" });
    await t8.s.click("[data-fis-tamamla]");
    await t8.s.waitForSelector("[data-sayildi-uyarisi='giris']", { timeout: 20_000 });
    await duzen(t8.s, "Sayılmış malın uyarısı (Türkçe) 390 px", "[role=dialog],dialog[open]", true);
    await ekran(t8.s, "8-tamamla-tr-390");
    await t8.baglam.close();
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
