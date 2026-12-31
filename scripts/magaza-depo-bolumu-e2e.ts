/**
 * Depo bölümlerinin gerçek tarayıcı denemesi (docs/MAGAZA-STOK.md §16 › Depo bölümleri). Panelin derlenmiş hali (`next build`) kendi
 * portunda ve kendi veritabanında açılır; Chromium (Playwright) sahte kamerayla (scripts/sahte-kamera.ts). Kasa, veri katmanının
 * bildirim yazıcılarıyla öykünülür (imzalı uçlar ve hattın aynılığı: tests/stok-kasa-depo-db.test.ts).
 *
 * 1. Müdür (1280 px): Depolar'daki bağlantıdan üç bölüm art arda Enter ile yazılır; aynı ad reddedilir, kutudaki yazı kalır.
 * 2. Personel (320 px) mal kabulü varsayılan bölümle açar; okutma ekranında seçili bölüm görünür. Kamera penceresi açıkken okutur,
 *    pencereden çıkmadan bölümü değiştirir (liste açıkken okutma durur, Esc önce listeyi kapatır), ikinci bölüme okutur.
 * 3. Bağlantı kesikken okutur: seçili bölüm okutmayla kuyrukta durur, bağlantı gelince o bölüme yazılır.
 * 4. Yanlış bölümde okutulanların hepsi "Move to another section" ile, tek okutma "Change section" ile değişir.
 * 5. Tamamlanır, kasa uygular: Ürün bul ve Stok özeti bölümleri yazar, toplam deponun miktarıdır; bölüm süzgeci adreste durur.
 * 6. Müdür stok çıkışında bölüm seçmeden okutur: Tamamla penceresi "Which section did you take it from?" sorar, yanıtlanmadan
 *    tamamlanmaz ("I don't know" da yanıttır), seçilen bölüm yazılır. Kapanan belgeye gelen okutmayı yetkili belgede görür; kaynakta
 *    bilinenden fazlası aktarılırken personelin uyarısında sayı yoktur (ikisi de 320 px).
 *    Bölüm yanıtının yanıtı zayıf ağda kaybolursa soru yeniden okunur, yanıtlanmış ürün Tamamla'yı kapalı tutmaz (320 px).
 * 7. Depo sayımı: personel tek bölümde sayar; ekranda uyarı, bitişte okutulmayan bölümün yalnız adı. Kasanın farkından sonra müdür
 *    sıfırlanacak bölümü adediyle görür, kutuyu işaretlemeden onaylayamaz; uygulanınca dağılım sayılandır.
 * 8. Türkçe mağazada (320 px) aynı ekranlar Türkçe; bölümü olmayan depoya mal kabulde de bölüm listesi
 *    durur (1. bölüm, 2. bölüm, 3. bölüm hazır), okutma ekranında ve kamerada; seçim zorunlu değildir.
 * 9. Telefon düzeni (320, 390 ve 430 px; iki dil; 17 bölümlü depo, uzun adlar): Depolar listesinde ad okunur, düğme kesilmez;
 *    kayıt sürerken yazılan bölüm adı kaybolmaz; şimdiki bölüm kaydırınca da görünür; "Move to another section" cümlesi ve
 *    "Change section" hatası ekranda ve ekranın dilinde (belge başka cihazda tamamlanınca da); uzun bölüm adı kesilmez, "Which
 *    section did you take it from?" düğmelerinden de taşmaz; kameranın bölüm listesi odağı alır; bağlantı koparken yazılan adların
 *    hiçbiri kaybolmaz.
 * 10. Bölüm sayfası: başka ürünün yerleştirilmemiş stoğu eksi Bölümsüz'ü örtmez.
 * 11. Bölümler arası taşıma: Stok özeti'ndeki eksi Bölümsüz'ün bağlantısından bölüm seçilip düzeltilir (müdür, 1280 px; uzun bölüm
 *    adlı düğmeler 320 px'te de sığar). Düzeltme yazılıp yanıtı kaybolunca sayfa yenilenir ve yeniden denenir: bir kez yazılır,
 *    yeniden sorulmaz, başka kaynak seçilince ürün seçili gelmez. Aynı eksik yeniden oluşunca aynı bağlantı (sayfa yenilenmeden) ve
 *    tarayıcının geri düğmesi yeniden sorar. Uzun ürün adı 320 px'te sığar. Seçilemeyen deponun bağlantısı başka deponun malını açmaz. Personel
 *    (320 px) transfer listesinden açar, "1 piece" ile okutur (adet bir artar), "All", arama ve "Select all shown" ile seçer; bağlantı kesikken
 *    taşır: yalnız "Try again" kalır, sayfa yenilenince de; bağlantı gelince bir kez yazılır. Kasayı bekleyen belgenin ürünü
 *    seçilemez, sayım açıkken taşınmaz. Bir kategorinin hepsi taşınınca kalan ürünler listelenir, "Undo" geri alır. Kaynakta olmayan ürün okutulunca yeri yazar. Dolu bölümün arşiv reddinden ekran açılır;
 *    transfer formu adresteki depo ve bölümle dolu gelir. Türkçe mağazada ekran Türkçe.
 * Her ekranda yatay taşma yok, bölümle ilgili düğmeler en az 44 px; İngilizce mağazada Türkçe harf yok.
 *
 *   createdb lm_bolum_e2e
 *   DATABASE_URL=postgres://localhost/lm_bolum_e2e npx tsx scripts/predeploy.ts
 *   DATABASE_URL=postgres://localhost/lm_bolum_e2e npx next build
 *   NODE_PATH=<playwright'ın node_modules'ü> E2E_DATABASE_URL=postgres://localhost/lm_bolum_e2e npx tsx scripts/magaza-depo-bolumu-e2e.ts
 *
 * Seçenekler (ortam): E2E_PORT (3931), E2E_EKRAN (ekran görüntülerinin klasörü). Playwright panelin bağımlılığı değil.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import postgres from "postgres";

import { yalnizBuAdres } from "../src/server/db/adres";
import { sahteKamera } from "./sahte-kamera";
import { isLocalDbUrl } from "./test-db";

const root = process.cwd();
const yukle = createRequire(join(root, "package.json"));
const DB_URL = process.env.E2E_DATABASE_URL?.trim() ?? "";
const PORT = Number(process.env.E2E_PORT ?? 3931);
const BASE = `http://localhost:${PORT}`;
const EKRAN = process.env.E2E_EKRAN?.trim() || null;
const SUBE = "e2e-bolum";
const SUBE_TR = "e2e-bolum-tr";
const KASA = "KASA-e2e-bolum";
const EPOSTALAR = ["e2e-bolum-mudur@ornek.test", "e2e-bolum-personel@ornek.test", "e2e-bolum-tr@ornek.test"];
const DEPOLAR = "/panel/magaza/depolar";
const BOLUMLER = "/panel/magaza/bolumler";
/** Yalnız sonunda ayrılan iki uzun ad (en çok 40 karakter) */
const UZUN = ["Cage left wall by the loading door lower", "Cage left wall by the loading door upper"];
const MK = "/panel/magaza/mal-kabul";
const CIKIS = "/panel/magaza/stok-cikisi";
const TRANSFER = "/panel/magaza/depo-transferi";
const SAYIM = "/panel/magaza/sayim";

interface Oge {
  boundingBox(): Promise<{ width: number; height: number } | null>;
  isVisible(): Promise<boolean>;
  evaluate<T>(f: (e: Element) => T): Promise<T>;
}
interface Sayfa {
  goto(url: string, o?: Record<string, unknown>): Promise<unknown>;
  goBack(o?: Record<string, unknown>): Promise<unknown>;
  url(): string;
  evaluate<T, A = undefined>(f: (a: A) => T | Promise<T>, a?: A): Promise<T>;
  waitForFunction<A>(f: (a: A) => unknown, a?: A, o?: Record<string, unknown>): Promise<unknown>;
  waitForURL(re: RegExp, o?: Record<string, unknown>): Promise<void>;
  waitForSelector(s: string, o?: Record<string, unknown>): Promise<unknown>;
  click(s: string, o?: Record<string, unknown>): Promise<void>;
  fill(s: string, v: string): Promise<void>;
  selectOption(s: string, v: string): Promise<unknown>;
  keyboard: { type(t: string, o?: { delay?: number }): Promise<void>; press(k: string): Promise<void> };
  screenshot(o: Record<string, unknown>): Promise<unknown>;
  addInitScript(betik: string): Promise<void>;
  on(olay: "pageerror", f: (e: Error) => void): void;
  route(url: string, f: (r: { request(): { method(): string; postData(): string | null }; continue(): Promise<void>; fetch(): Promise<unknown>; abort(): Promise<void> }) => Promise<void>): Promise<void>;
  unroute(url: string): Promise<void>;
  setViewportSize(v: { width: number; height: number }): Promise<void>;
  isVisible(s: string): Promise<boolean>;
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
const kodOf = (i: number) => ean13(`629${String(700 + i).padStart(9, "0")}`);
const URUNLER = ["Duvet Cover Beige", "Bath Towel Grey", "Table Runner Linen"];

async function bekle(kosul: () => Promise<boolean>, ms: number, ad: string): Promise<void> {
  const son = Date.now() + ms;
  while (Date.now() < son) {
    if (await kosul().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 200));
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
    [SUBE, "Kilimani E2E", "KE", "KES", "en", 47],
    [SUBE_TR, "Deneme mağazası E2E", "TR", "TRY", "tr", 48],
  ] as const) {
    await sql`DELETE FROM branches WHERE id = ${id}`;
    await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order, country, currency, business_type, sector, locale, features)
              VALUES (${id}, ${ad}, 'fiziksel', 'asilpos', true, ${sira}, ${ulke}, ${para}, 'perakende', 'ev_yasam', ${dil}, ${ozellik})`;
    // Kasa seviye 3 (depoları bilir) ve boş gerçek özet: depo dağılımı bilinir
    await sql`INSERT INTO integration_state (key, value) VALUES (${`pos_kasa_stok:${id}`}, ${sql.json({ seviye: 3, at: new Date().toISOString() })}) ON CONFLICT (key) DO UPDATE SET value = excluded.value`;
    await sql`INSERT INTO magaza_stok_ozetleri (branch_id, egitim, an, neden, bakiyeler, depo_bakiyeleri, kasa_kimligi, anahtar)
              VALUES (${id}, false, now() - interval '1 day', 'belge', '[]'::jsonb, '[]'::jsonb, ${KASA}, ${randomUUID()})`;
  }
  const urun: number[] = [];
  for (const [i, ad] of URUNLER.entries()) {
    const [r] = await sql<{ id: number }[]>`INSERT INTO perakende_urunler (branch_id, ad, barkod, kategori_yolu, satis_birimi, fiyat) VALUES (${SUBE}, ${ad}, ${kodOf(i)}, 'Bedroom', 'adet', ${100_000 + i}) RETURNING id`;
    urun.push(r.id);
  }
  await sql`INSERT INTO perakende_urunler (branch_id, ad, barkod, kategori_yolu, satis_birimi, fiyat) VALUES (${SUBE_TR}, 'Nevresim bej', ${kodOf(0)}, 'Yatak odası', 'adet', 100000)`;
  const depo = async (sube: string, ad: string) => Number((await sql<{ id: number }[]>`INSERT INTO magaza_depolari (branch_id, ad) VALUES (${sube}, ${ad}) RETURNING id`)[0].id);
  // Çok bölümlü depo: 15 raf ve uzun adlı iki yer
  const depoCok = await depo(SUBE, "Long shelf room");
  for (const ad of [...Array.from({ length: 15 }, (_, i) => `Shelf C${i + 1}`), ...UZUN]) await sql`INSERT INTO magaza_depo_bolumleri (branch_id, depo_id, ad) VALUES (${SUBE}, ${depoCok}, ${ad})`;
  return {
    depoCok,
    mudur: await kisi("Wanjiru", EPOSTALAR[0], "manager", SUBE),
    personel: await kisi("Otieno", EPOSTALAR[1], "staff", SUBE),
    tr: await kisi("Deniz", EPOSTALAR[2], "manager", SUBE_TR),
    urun,
    depo: await depo(SUBE, "Back room"),
    depoTr: await depo(SUBE_TR, "Arka depo"),
    bosDepoTr: await depo(SUBE_TR, "Üst kat"),
  };
}

const TELEFON = { viewport: { width: 320, height: 640 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "en-GB" };
const BILGISAYAR = { viewport: { width: 1280, height: 900 }, locale: "en-GB" };

const metinOf = (s: Sayfa, q: string) => s.evaluate((x) => document.querySelector(x)?.textContent ?? "", q);
const varMi = (s: Sayfa, q: string) => s.evaluate((x) => !!document.querySelector(x), q);
const ozellikOf = (s: Sayfa, q: string, ad: string) => s.evaluate(([x, a]) => document.querySelector(x)?.getAttribute(a) ?? null, [q, ad] as const);
const bekleyen = (s: Sayfa) => s.evaluate(() => Number(document.querySelector("[data-kuyruk]")?.getAttribute("data-bekleyen") ?? -1));
/** Son okutma kuyruğa yazılmadan da sıfır görünür: arka arkaya iki kez boş olmalı */
const bosKuyruk = async (s: Sayfa) => {
  await bekle(
    async () => {
      if ((await bekleyen(s)) !== 0) return false;
      await new Promise((r) => setTimeout(r, 500));
      return (await bekleyen(s)) === 0;
    },
    20_000,
    "kuyruk boşalmadı",
  );
};
const birak = (s: Sayfa) => s.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

/** Okuyucu gibi: karakterler ve Enter; satır çizilene kadar */
async function okut(s: Sayfa, kod: string): Promise<void> {
  const once = await s.evaluate(() => window.__sayimCizim?.length ?? 0);
  await s.keyboard.type(kod, { delay: 5 });
  await s.keyboard.press("Enter");
  await s.waitForFunction((n) => (window.__sayimCizim?.length ?? 0) > n, once, { timeout: 10_000 });
}
/** Kod kameraya gösterilir, pencere okuyana kadar beklenir; sonra çekilir */
async function goster(s: Sayfa, kod: string): Promise<void> {
  await s.evaluate((k) => void (window.__kamera!.kod = k), kod);
  await s.waitForFunction((k) => document.querySelector("[data-kamera-kod]")?.getAttribute("data-kamera-kod") === k, kod, { timeout: 20_000 });
  await s.evaluate(() => void (window.__kamera!.kod = null));
}
async function duzen(s: Sayfa, ad: string, alan: string, turkce = false): Promise<void> {
  // Pencereler alttan kayarak gelir: hareket bitsin
  await new Promise((r) => setTimeout(r, 400));
  const d = await s.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  denetle(d.sw <= d.cw, `${ad}: yatay taşma yok (${d.sw} / ${d.cw} px)`);
  const kucuk: string[] = [];
  for (const o of await s.$$(`${alan} button, ${alan} select, ${alan} input:not([type=checkbox]):not([type=radio])`)) {
    if (!(await o.isVisible())) continue;
    const k = await o.boundingBox();
    if (k && k.width > 0 && (k.height < 43.5 || k.width < 43.5)) kucuk.push(`${await o.evaluate((e) => e.getAttribute("aria-label") ?? e.textContent?.trim().slice(0, 24) ?? e.tagName)} ${Math.round(k.width)}x${Math.round(k.height)}`);
  }
  if (d.cw < 768) denetle(!kucuk.length, `${ad}: hedefler en az 44 px${kucuk.length ? ` (${kucuk.join(", ")})` : ""}`);
  const metin = await metinOf(s, alan);
  if (!turkce) denetle(metin.length > 0 && !/[çğışöüÇĞİŞÖÜ]/.test(metin), `${ad}: Türkçe harf yok`);
}

/** Ögenin merkezi ekranda mı ve üstünde başka öge yok mu */
const gorunurMu = (s: Sayfa, q: string) =>
  s.evaluate((x) => {
    const e = document.querySelector(x);
    if (!e) return false;
    const k = e.getBoundingClientRect();
    if (k.height === 0 || k.top < 0 || k.bottom > window.innerHeight) return false;
    const ust = document.elementFromPoint(k.left + k.width / 2, k.top + k.height / 2);
    return !!ust && (e.contains(ust) || ust.contains(e));
  }, q);
/** Ögenin ve içindekilerin yazısı kesiliyor mu (tek satır üç nokta ya da satır sınırı) */
const kesikMi = (s: Sayfa, q: string) =>
  s.evaluate((x) => {
    const e = document.querySelector(x);
    if (!e) return true;
    return [e, ...e.querySelectorAll("*")].some((y) => getComputedStyle(y).overflow === "hidden" && (y.scrollWidth > y.clientWidth + 1 || y.scrollHeight > y.clientHeight + 1));
  }, q);
/** Sunucu eylemleri gecikir (yavaş ağ) */
const yavaslat = (s: Sayfa, ms: number) =>
  s.route("**/panel/magaza/**", async (r) => {
    if (r.request().method() === "POST") await new Promise((c) => setTimeout(c, ms));
    await r.continue();
  });

/**
 * Zayıf ağ: gövdesi uyan ilk sunucu eyleminin yanıtı kaybolur. `yazildi`: istek sunucuda işlenir, yalnız yanıtı gelmez; değilse
 * istek hiç ulaşmaz. `sonrakiler`: ardından gelen eylemler de ulaşmaz (`unroute` ile biter). Kaç eylem düştü, onu döndürür
 */
const yanitiKaybet = async (s: Sayfa, uyan: RegExp, yazildi: boolean, sonrakiler = false) => {
  let dusen = 0;
  await s.route("**/panel/magaza/**", async (r) => {
    if (r.request().method() !== "POST" || (dusen ? !sonrakiler : !uyan.test(r.request().postData() ?? ""))) return r.continue();
    if (!dusen++ && yazildi) await r.fetch();
    await r.abort();
  });
  return () => dusen;
};

function sunucuyuAc(env: Record<string, string>): ChildProcess {
  const p = spawn(process.execPath, [join(root, "node_modules/next/dist/bin/next"), "start", "-p", String(PORT)], { cwd: root, env: { ...process.env, ...env, NODE_ENV: "production", PORT: String(PORT) }, stdio: ["ignore", "pipe", "pipe"] });
  p.stderr?.on("data", (d: Buffer) => {
    if (/error/i.test(d.toString())) process.stderr.write(`  [sunucu] ${d.toString().slice(0, 300)}`);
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
  Object.assign(process.env, { AUTH_SECRET, NODE_ENV: "production", ...yalnizBuAdres(DB_URL) });
  const req = createRequire(join(root, "scripts/x.js"));
  const sOnly = req.resolve("server-only");
  req.cache[sOnly] = { id: sOnly, filename: sOnly, loaded: true, exports: {} } as unknown as NodeJS.Module;
  const session = (await import("../src/server/auth/session")) as typeof import("../src/server/auth/session");
  const b = await import("../src/server/perakende/stok-belgesi");
  const sql = postgres(DB_URL, { max: 2, onnotice: () => {} });
  let sunucu: ChildProcess | null = null;
  const tarayici = await pw.chromium.launch().catch(() => pw!.chromium.launch({ channel: "chrome" }));

  const oturumlu = async (k: Kisi, o: Record<string, unknown>): Promise<{ s: Sayfa; baglam: Baglam }> => {
    const baglam = await tarayici.newContext(o);
    const guvenli = session.SESSION_COOKIE.startsWith("__Host-");
    await baglam.addCookies([{ name: session.SESSION_COOKIE, value: await session.signSession({ sub: String(k.id), name: k.name, role: k.role, sv: k.sv }), url: guvenli ? BASE.replace(/^http:/, "https:") : BASE, httpOnly: true, secure: guvenli, sameSite: "Lax" }]);
    const s = await baglam.newPage();
    s.on("pageerror", (e) => hatalar.push(`sayfa hatası (${k.name}): ${e.message}`));
    await s.addInitScript(`var __name = (f) => f; window.__yerelKalsin = false; (${sahteKamera.toString()})();`);
    return { s, baglam };
  };
  const ekran = async (s: Sayfa, ad: string) => {
    if (EKRAN) await s.screenshot({ path: join(EKRAN, `${ad}.png`) });
  };
  const hazir = (s: Sayfa) => s.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
  const belgeNo = (s: Sayfa) => Number(/(\d+)$/.exec(s.url())![1]);

  // ---- Kasanın öykünmesi: tek deponun miktarları
  const kasada = new Map<number, number>();
  const uygula = async (depo: number, belge: number) => {
    const [x] = await sql<{ surum: number; tur: string; sayilmayanlar: string | null }[]>`SELECT surum, tur, sayilmayanlar FROM magaza_stok_belgeleri WHERE id = ${belge}`;
    const satirlar = await sql<{ urun_id: number; sayilan: number; sayilmadi: boolean }[]>`SELECT urun_id, sayilan, sayilmadi FROM magaza_stok_belge_satirlari WHERE belge_id = ${belge} ORDER BY urun_id`;
    const uygulanan: [number, number][] = [];
    for (const r of satirlar) {
      if (x.tur === "sayim" && r.sayilmadi && x.sayilmayanlar !== "sifirla") continue;
      kasada.set(r.urun_id, x.tur === "sayim" ? (r.sayilmadi ? 0 : r.sayilan) : (kasada.get(r.urun_id) ?? 0) + (x.tur === "mal_kabul" ? r.sayilan : -r.sayilan));
      uygulanan.push([r.urun_id, x.tur === "sayim" && r.sayilmadi ? 0 : r.sayilan]);
    }
    await b.kasaUygulandiYaz(SUBE, {
      belge,
      surum: x.surum,
      kasa: KASA,
      egitim: false,
      an: new Date(),
      uygulanan,
      uygulanmayan: [],
      bakiyeler: uygulanan.map(([u]) => [u, kasada.get(u)!]),
      depoBakiyeleri: uygulanan.map(([u]) => [depo, u, kasada.get(u)!]),
      anahtar: randomUUID(),
    });
  };
  /** Defterin bölümleri: ada göre miktar (sıfırsız) */
  const defter = async (urun: number) =>
    Object.fromEntries((await sql<{ ad: string; n: number }[]>`SELECT b.ad, sum(h.miktar)::int AS n FROM magaza_stok_bolum_hareketleri h JOIN magaza_depo_bolumleri b ON b.id = h.bolum_id WHERE h.urun_id = ${urun} GROUP BY b.ad HAVING sum(h.miktar) <> 0 ORDER BY b.ad`).map((r) => [r.ad, r.n]));
  /** Belgenin geçerli okutmaları: "ürün sırası:bölüm" → adet */
  const okutmalar = async (belge: number, urun: number[]) =>
    Object.fromEntries((await sql<{ urun_id: number; ad: string | null; n: number }[]>`SELECT o.urun_id, b.ad, sum(o.adet)::int AS n FROM magaza_stok_okutmalari o LEFT JOIN magaza_depo_bolumleri b ON b.id = o.bolum_id WHERE o.belge_id = ${belge} GROUP BY 1, 2 HAVING sum(o.adet) <> 0 ORDER BY 1, 2`).map((r) => [`${urun.indexOf(r.urun_id)}:${r.ad ?? "yok"}`, r.n]));
  const ayni = (a: unknown, c: unknown) => JSON.stringify(a) === JSON.stringify(c);

  try {
    const v = await hazirla(sql);
    sunucu = sunucuyuAc({ ...yalnizBuAdres(DB_URL), AUTH_SECRET, ADMIN_2FA_OPTIONAL: "1" });
    await bekle(async () => (await fetch(`${BASE}/giris`, { redirect: "manual" })).status < 500, 60_000, "sunucu açılmadı");
    console.log(`Sunucu ${BASE}, Chromium ${tarayici.version()}`);

    console.log("1. Bölümleri yaz (müdür, 1280 px)");
    const m = await oturumlu(v.mudur, BILGISAYAR);
    await m.s.goto(`${BASE}${DEPOLAR}`, { waitUntil: "networkidle" });
    denetle(/Sections \(0\)/.test(await metinOf(m.s, "[data-depo-bolumleri]")), "Depolar'da bağlantı: Sections (0)");
    await m.s.click("[data-depo-bolumleri]");
    await m.s.waitForURL(new RegExp(`/panel/magaza/bolumler\\?yer=${v.depo}$`));
    await m.s.waitForSelector("[data-yeni-bolum]");
    await m.s.click("[data-yeni-bolum]");
    for (const [i, ad] of ["Shelf A10", "Shelf A2", "Shelf B1"].entries()) {
      await m.s.keyboard.type(ad, { delay: 90 });
      await m.s.keyboard.press("Enter");
      await m.s.waitForFunction((n) => document.querySelectorAll("[data-depo-bolumu]").length === n, i + 1, { timeout: 15_000 });
    }
    const adlar = await m.s.evaluate(() => [...document.querySelectorAll("[data-depo-bolumu] span:first-child")].map((x) => x.textContent));
    denetle(ayni(adlar, ["Shelf A2", "Shelf A10", "Shelf B1"]), `üç ad Enter ile art arda, sayıya göre sıralı (${adlar.join(", ")})`);
    await m.s.keyboard.type("shelf a2", { delay: 90 });
    await m.s.keyboard.press("Enter");
    await m.s.waitForSelector("[data-bolum-hatasi]");
    denetle((await m.s.evaluate(() => (document.querySelector("[data-yeni-bolum]") as HTMLInputElement).value)) === "shelf a2", "aynı ad reddedilir, yazılan kutuda kalır");
    await duzen(m.s, "Bölümler 1280 px", "main [data-bolum-ekle-formu]");
    await ekran(m.s, "bolumler-1280");
    const bolum = new Map((await sql<{ id: number; ad: string }[]>`SELECT id, ad FROM magaza_depo_bolumleri WHERE depo_id = ${v.depo}`).map((r) => [r.ad, r.id]));
    const [a2, a10, b1] = ["Shelf A2", "Shelf A10", "Shelf B1"].map((x) => bolum.get(x)!);

    console.log("2. Mal kabul, kamera penceresi açık (personel, 320 px)");
    const p = await oturumlu(v.personel, TELEFON);
    await p.s.goto(`${BASE}${MK}/yeni`, { waitUntil: "networkidle" });
    await p.s.click("[data-fis-ac-formu] input[value='tedarikci']");
    await p.s.fill("[data-belge-no]", "INV-0077");
    await p.s.fill("[data-tedarikci]", "Acme Textiles");
    denetle(!(await varMi(p.s, "[data-bolum-secimi]")), "yer Mağaza iken bölüm sorulmaz");
    await p.s.selectOption("#fis-yer", String(v.depo));
    await p.s.waitForSelector("[data-bolum-secimi]");
    await p.s.selectOption("[data-bolum-secimi]", String(a2));
    await duzen(p.s, "Mal kabul aç 320 px", "[data-fis-ac-formu]");
    await p.s.click("[data-fis-ac]");
    await p.s.waitForURL(/\/mal-kabul\/\d+$/, { timeout: 20_000 });
    const mk = belgeNo(p.s);
    await hazir(p.s);
    denetle((await ozellikOf(p.s, "[data-bolum-secici]", "data-bolum-secici")) === String(a2), "okutma ekranı varsayılan bölümle başlar");
    await duzen(p.s, "Okutma ekranı 320 px", "[data-sayim-ekrani]");
    await ekran(p.s, "okutma-320");
    // Sayfa doğrudan açılır: yumuşak geçişte kamera düğmesi önce sayfayı yeniler (barkod-kamera-e2e.ts › 3)
    await p.s.goto(`${BASE}${MK}/${mk}`, { waitUntil: "networkidle" });
    await hazir(p.s);
    await p.s.click("[data-kamera-dugmesi]");
    await p.s.waitForSelector("[data-kamera-penceresi][data-durum='canli']", { timeout: 30_000 });
    denetle(/Section\s*Shelf A2/.test(await metinOf(p.s, "[data-kamera-secim]")), "kamera penceresinde şimdiki bölüm");
    await goster(p.s, kodOf(0));
    await p.s.click("[data-kamera-secim]");
    await p.s.waitForSelector("[data-kamera-secim-listesi]");
    denetle((await ozellikOf(p.s, "[data-kamera-penceresi]", "data-durum")) === "bekletildi", "bölüm listesi açıkken okutma durur");
    await duzen(p.s, "Kamerada bölüm listesi 320 px", "[data-kamera-secim-listesi]");
    await ekran(p.s, "kamera-bolum-listesi-320");
    await p.s.keyboard.press("Escape");
    denetle(!(await varMi(p.s, "[data-kamera-secim-listesi]")) && (await varMi(p.s, "[data-kamera-penceresi][open]")), "Esc önce listeyi kapatır, kamera açık kalır");
    await p.s.click("[data-kamera-secim]");
    await p.s.click(`[data-kamera-secim-listesi] [data-bolum-secenegi='${b1}']`);
    await p.s.waitForSelector("[data-kamera-penceresi][data-durum='canli']");
    denetle(/Shelf B1/.test(await metinOf(p.s, "[data-kamera-secim]")), "seçince liste kapanır, okutma sürer");
    await goster(p.s, kodOf(1));
    await duzen(p.s, "Kamera penceresi 320 px", "[data-kamera-penceresi]");
    await ekran(p.s, "kamera-320");
    await p.s.click("[data-kamera-kapat]");
    await bosKuyruk(p.s);
    denetle(ayni(await okutmalar(mk, v.urun), { "0:Shelf A2": 1, "1:Shelf B1": 1 }), `iki ürün iki bölüme (${JSON.stringify(await okutmalar(mk, v.urun))})`);

    console.log("3. Çevrimdışı okutma");
    await p.baglam.setOffline(true);
    await birak(p.s);
    await okut(p.s, kodOf(0));
    await okut(p.s, kodOf(0));
    await okut(p.s, kodOf(2));
    await p.baglam.setOffline(false);
    await p.s.evaluate(() => window.dispatchEvent(new Event("online")));
    await bosKuyruk(p.s);
    denetle(ayni(await okutmalar(mk, v.urun), { "0:Shelf A2": 1, "0:Shelf B1": 2, "1:Shelf B1": 1, "2:Shelf B1": 1 }), "çevrimdışı okutmalar seçili bölüme yazıldı");

    console.log("4. Belge açıkken düzeltme");
    await bekle(async () => (await ozellikOf(p.s, `[data-belge-bolumu='${b1}']`, "data-adet")) === "4", 15_000, "belgedeki bölümler");
    await p.s.click(`[data-belge-bolumu='${b1}'] [data-baska-bolume]`);
    await p.s.click(`[data-bolum-tasi] [data-bolum-secenegi='${a10}']`);
    denetle(/3 products scanned into Shelf B1 in this document go to Shelf A10/.test(await metinOf(p.s, "[data-bolum-tasi-metni]")), "onay cümlesi");
    await duzen(p.s, "Başka bölüme al 320 px", "dialog[open]");
    await ekran(p.s, "baska-bolume-320");
    await p.s.click("[data-bolum-tasi-onay]");
    await bekle(async () => !(await varMi(p.s, "[data-bolum-tasi]")), 15_000, "taşıma bitmedi");
    denetle(ayni(await okutmalar(mk, v.urun), { "0:Shelf A10": 2, "0:Shelf A2": 1, "1:Shelf A10": 1, "2:Shelf A10": 1 }), "o bölümde okutulanların hepsi taşındı");
    // Son okutma (ürün 3) tek başına Bölümsüz'e
    await p.s.click("[data-bolumu-degistir]");
    await p.s.click("[data-bolum-tasi] [data-bolum-secenegi='yok']");
    await bekle(async () => !(await varMi(p.s, "[data-bolum-tasi]")), 15_000, "tek okutma değişmedi");
    denetle(ayni(await okutmalar(mk, v.urun), { "0:Shelf A10": 2, "0:Shelf A2": 1, "1:Shelf A10": 1, "2:yok": 1 }), "tek okutma Bölümsüz'e alındı");

    console.log("5. Tamamla, kasa uygular, stok ekranları");
    await p.s.click("[data-fis-eylemleri-ekran] [data-fis-tamamla]");
    await p.s.waitForSelector("[data-tamamla-ozeti]");
    denetle(!(await varMi(p.s, "[data-bolum-sorulari]")), "mal kabulde bölüm sorusu yok");
    await p.s.click("[data-tamamla-onay]");
    await bekle(async () => (await sql`SELECT 1 FROM magaza_stok_belgeleri WHERE id = ${mk} AND durum = 'onaylandi'`).length === 1, 15_000, "mal kabul tamamlanmadı");
    denetle(ayni(await defter(v.urun[0]), {}), "kasa uygulayana dek bölümlere yazılmaz");
    await uygula(v.depo, mk);
    denetle(ayni(await defter(v.urun[0]), { "Shelf A10": 2, "Shelf A2": 1 }), "uygulanınca bölümlere yazıldı");
    await m.s.goto(`${BASE}/panel/magaza/stok?yer=${v.depo}`, { waitUntil: "networkidle" });
    const stokMetni = await metinOf(m.s, "main");
    denetle(/Shelf A2/.test(stokMetni) && /Shelf A10/.test(stokMetni) && /No section/.test(stokMetni), "Stok özeti bölümleri ve Bölümsüz'ü yazar");
    await m.s.selectOption("[data-bolum-suzgeci]", String(a10));
    await m.s.waitForURL(new RegExp(`bolum=${a10}`), { timeout: 15_000 });
    await bekle(async () => !(await metinOf(m.s, "main")).includes(URUNLER[2]), 15_000, "süzgeç");
    denetle((await metinOf(m.s, "main")).includes(URUNLER[0]), "bölüm süzgeci adreste, yalnız o bölümün ürünleri");
    await ekran(m.s, "stok-1280");
    await p.s.goto(`${BASE}/panel/magaza/urun-bul`, { waitUntil: "networkidle" });
    await p.s.waitForSelector("[data-urun-bul]");
    await birak(p.s);
    await p.s.keyboard.type(kodOf(0), { delay: 5 });
    await p.s.keyboard.press("Enter");
    await p.s.waitForSelector("[data-urun-karti] [data-bolum-paylari]", { timeout: 15_000 });
    const paylar = await p.s.evaluate(() => [...document.querySelectorAll("[data-urun-karti] [data-bolum]")].map((x) => Number(x.getAttribute("data-miktar"))));
    denetle(ayni(paylar, [1, 2]), `Ürün bul bölümleri sırayla yazar (${paylar.join(", ")})`);
    await duzen(p.s, "Ürün bul 320 px", "[data-urun-karti]");
    await ekran(p.s, "urun-bul-320");

    console.log("6. Stok çıkışı: hangi bölümden?");
    await m.s.goto(`${BASE}${CIKIS}/yeni`, { waitUntil: "networkidle" });
    await m.s.click("[data-fis-ac-formu] input[value='hasar']");
    await m.s.selectOption("#fis-yer", String(v.depo));
    await m.s.click("[data-fis-ac]");
    await m.s.waitForURL(/\/stok-cikisi\/\d+$/, { timeout: 20_000 });
    const cikis = belgeNo(m.s);
    await hazir(m.s);
    denetle((await ozellikOf(m.s, "[data-bolum-secici]", "data-bolum-secici")) === "yok", "varsayılan seçilmediyse Bölümsüz");
    await birak(m.s);
    await okut(m.s, kodOf(0));
    await bosKuyruk(m.s);
    await m.s.click("[data-fis-eylemleri-ekran] [data-fis-tamamla]");
    await m.s.waitForSelector("[data-bolum-sorulari]", { timeout: 15_000 });
    denetle(/Which section did you take it from\?/.test(await metinOf(m.s, "[data-bolum-sorulari]")), "Tamamla sorar");
    await ekran(m.s, "tamamla-sorusu-1280");
    // Yanıtsız soruyla tamamlanmaz; "I don't know" yanıttır, sonra bölüm seçilebilir
    const onayKapali = () => m.s.evaluate(() => (document.querySelector("[data-tamamla-onay]") as HTMLButtonElement | null)?.disabled ?? null);
    denetle((await onayKapali()) === true && /1 product still needs an answer/.test(await metinOf(m.s, "[data-bolum-yanit-bekleyen]")), "yanıtsız soruyla düğme kapalı ve nedeni yazar");
    await m.s.click("[data-bolum-bilmiyorum]");
    denetle((await onayKapali()) === false && !(await varMi(m.s, "[data-bolum-yanit-bekleyen]")), "Bilmiyorum denince düğme açılır");
    // Yanlış düğmeye basıldı: pencerede düzeltilir
    await m.s.click(`[data-bolum-yanit-secenegi='${a2}']`);
    await m.s.waitForSelector(`[data-bolum-yaniti='${a2}']`, { timeout: 15_000 });
    const duzeltilir = await varMi(m.s, `[data-bolum-yanit-secenegi='${a10}']`);
    denetle(duzeltilir, "yanıttan sonra bölüm düğmeleri durur");
    if (duzeltilir) {
      await m.s.click(`[data-bolum-yanit-secenegi='${a10}']`);
      await m.s.waitForSelector(`[data-bolum-yaniti='${a10}']`, { timeout: 15_000 });
    }
    await m.s.click("[data-tamamla-onay]");
    await bekle(async () => (await sql`SELECT 1 FROM magaza_stok_belgeleri WHERE id = ${cikis} AND durum = 'onaylandi'`).length === 1, 15_000, "çıkış tamamlanmadı");
    await uygula(v.depo, cikis);
    denetle(ayni(await defter(v.urun[0]), { "Shelf A10": 1, "Shelf A2": 1 }), "yanıtlanan bölümden düştü");
    // Kapanan belgeye gelen okutma: belge değişmez, yetkili 320 px'te ürünü ve adedi görür, personele yazılmaz
    const mudurKisi = { id: v.mudur.id, name: v.mudur.name, role: v.mudur.role, branchId: SUBE };
    const personelKisi = { id: v.personel.id, name: v.personel.name, role: v.personel.role, branchId: SUBE };
    const yolla = (belge: number, adet: number, bolumId: number | null) => {
      const zaman = new Date().toISOString();
      return b.okutmalariYaz(personelKisi, belge, { cihaz: "e2e-bolum-tel-gec", cihazAdi: null, gonderim: zaman, olaylar: [{ id: randomUUID(), zaman, adet, urunId: v.urun[0], bolumId }] });
    };
    await yolla(cikis, 3, null).catch(() => null);
    const mt = await oturumlu(v.mudur, TELEFON);
    await mt.s.goto(`${BASE}${CIKIS}/${cikis}`, { waitUntil: "networkidle" });
    const yazilmayan = await metinOf(mt.s, "[data-yazilmayan-okutmalar]");
    denetle(yazilmayan.includes(URUNLER[0]) && yazilmayan.includes(kodOf(0)) && /3$/.test(yazilmayan), `yetkili yazılmayan okutmaları görür ("${yazilmayan.slice(0, 160)}")`);
    denetle(/with a new stock removal/.test(yazilmayan) && !/goods receipt/.test(yazilmayan), "çıkışta kart yeni stok çıkışını söyler");
    await duzen(mt.s, "Yazılmayan okutmalar 320 px", "[data-yazilmayan-okutmalar]");
    await ekran(mt.s, "yazilmayan-320");
    await mt.s.goto(`${BASE}${CIKIS}`, { waitUntil: "networkidle" });
    denetle(await varMi(mt.s, `[data-fis-satiri='${cikis}'] [data-yazilmayan-var]`), "yetkilinin listesinde işaret");
    await p.s.goto(`${BASE}${CIKIS}`, { waitUntil: "networkidle" });
    denetle(!(await varMi(p.s, "[data-yazilmayan-var]")), "personelin listesinde işaret yok");
    await p.s.goto(`${BASE}${CIKIS}/${cikis}`, { waitUntil: "networkidle" });
    denetle(!(await varMi(p.s, "[data-yazilmayan-okutmalar]")), "personelin sayfasında yazılmayan okutmalar yok");
    // Kaynakta bilinenden fazlası: personele yalnız "kaynağı kontrol edin", yetkiliye ürün ve adet. Bilmiyorum 320 px'te sığar
    const fazla = (await b.belgeAc(personelKisi, SUBE, { tur: "transfer", depo: v.depo })).id;
    await yolla(fazla, 9, null);
    for (const [kim, s] of [["personel", p.s], ["yetkili", mt.s]] as const) {
      await s.goto(`${BASE}${TRANSFER}/${fazla}`, { waitUntil: "networkidle" });
      await hazir(s);
      await s.click("[data-fis-eylemleri-ekran] [data-fis-tamamla]");
      await s.waitForSelector("[data-tamamla-ozeti]", { timeout: 15_000 });
      if (kim === "personel") {
        const uyari = await metinOf(s, "[data-kaynaga-bak]");
        denetle(/Check the source/.test(uyari) && !/\d/.test(uyari) && !(await varMi(s, "[data-kaynak-uyarisi]")), "personelin kaynak uyarısında sayı yok");
      } else denetle((await metinOf(s, "[data-kaynak-uyarisi]")).includes(URUNLER[0]) && !(await varMi(s, "[data-kaynaga-bak]")), "yetkili kaynakta fazlası olan ürünü görür");
      // Pencere açılınca kaynak uyarısının cümlesi de düğmenin kapalı olma nedeni de kaydırmadan görünür
      const yerler = () => s.evaluate(() => {
        const [cumle, neden, dugme] = ["[data-kaynak-uyarisi-cumlesi], dialog[open] [data-kaynaga-bak]", "[data-bolum-yanit-bekleyen]", "[data-tamamla-onay]"].map((x) => document.querySelector(`dialog[open] ${x}`)?.getBoundingClientRect());
        return { uyari: !!cumle && !!neden && cumle.height > 0 && cumle.top >= 0 && cumle.bottom <= neden.top, neden: !!neden && !!dugme && neden.bottom <= dugme.top && neden.top >= 0 && dugme.bottom <= innerHeight };
      });
      // Alttan açılan pencere yerine oturunca
      await bekle(async () => (await yerler()).neden, 5_000, "pencere").catch(() => {});
      const gorunur = await yerler();
      denetle(gorunur.uyari && gorunur.neden, `${kim}: uyarı ve neden kaydırmadan görünür (${JSON.stringify(gorunur)})`);
      await duzen(s, `Transferi tamamla, ${kim}, 320 px`, "dialog[open]");
      await ekran(s, `transfer-tamamla-${kim}-320`);
      if (kim === "yetkili") {
        denetle(!(await gorunurMu(s, "[data-kaynak-urunleri] li")), "ürün listesi katlı açılır");
        await s.click("[data-kaynak-urunleri] summary");
        denetle(await s.isVisible("[data-kaynak-urunleri] li"), "dokununca ürünler görünür");
        await s.click("[data-kaynak-urunleri] summary");
      }
      // Son soru yanıtlanınca başka telefon hâlâ okutuyor olabilir: düğme kapalı, nedeni altbilgide, dokununca kutuya gider
      await s.click("[data-bolum-bilmiyorum]");
      const kapaliMi = () => s.evaluate(() => (document.querySelector("dialog[open] [data-tamamla-onay]") as HTMLButtonElement).disabled);
      denetle((await kapaliMi()) && (await gorunurMu(s, "[data-gec-kalan-bekleyen]")), `${kim}: onay kutusu işaretlenmeden düğmenin nedeni yazar`);
      await duzen(s, `Onay bekleyen Tamamla, ${kim}, 320 px`, "dialog[open]");
      await s.click("[data-gec-kalan-bekleyen]");
      denetle(await gorunurMu(s, "[data-gec-kalan-onay]"), `${kim}: neden, onay kutusuna götürür`);
      await ekran(s, `transfer-onay-kutusu-${kim}-320`);
      await s.click("[data-gec-kalan-onay]");
      denetle(!(await kapaliMi()) && !(await varMi(s, "[data-gec-kalan-bekleyen]")), `${kim}: işaretlenince düğme açılır`);
    }
    await b.belgeyiIptalEt(mudurKisi, fazla, "Wrong document");
    // Zayıf ağ: bölüm yanıtı yazıldı ama yanıtı gelmedi. Soru sunucudan yeniden okunur, yanıtlanmış ürün Tamamla'yı kapalı tutmaz
    const zayif = (await b.belgeAc(personelKisi, SUBE, { tur: "transfer", depo: v.depo })).id;
    await yolla(zayif, 1, null);
    const bolumu = async () => (await sql<{ bolum: string | null }[]>`SELECT bolum FROM magaza_stok_okutmalari WHERE belge_id = ${zayif}`)[0].bolum;
    const zayifAc = async () => {
      await b.okutmaBolumuDegistir(mudurKisi, zayif, { kaynakBolumId: a2 }, null);
      await b.okutmaBolumuDegistir(mudurKisi, zayif, { kaynakBolumId: a10 }, null);
      await mt.s.goto(`${BASE}${TRANSFER}/${zayif}`, { waitUntil: "networkidle" });
      await hazir(mt.s);
      await mt.s.click("[data-fis-eylemleri-ekran] [data-fis-tamamla]");
      await mt.s.waitForSelector("[data-bolum-sorulari]", { timeout: 15_000 });
    };
    const oturdu = (kosul: () => Promise<boolean>) => bekle(kosul, 8_000, "yanıt").then(() => true, () => false);
    const cevapli = () => oturdu(async () => !(await varMi(mt.s, "[data-bolum-sorusu]")) && !(await varMi(mt.s, "[data-bolum-yanit-bekleyen]")));
    const secenek = (id: number) => `[data-bolum-yanit-secenegi='${id}']`;
    const hataYazar = () => oturdu(async () => /it may have been saved\. .+\(P-202\)/.test(await metinOf(mt.s, "[data-bolum-sorusu]")));
    await zayifAc();
    let dusen = await yanitiKaybet(mt.s, /kaynakBolumId/, true);
    await mt.s.click(secenek(a2));
    denetle((await cevapli()) && dusen() === 1 && (await bolumu()) === "Shelf A2", "yanıtı kaybolan bölüm yanıtı: soru kalkar, Tamamla'yı kapatmaz");
    denetle(/scanning screen/.test(await metinOf(mt.s, "[data-tamamla-penceresi]")), "sorulmayan ürün adıyla ve düzeltme yeriyle yazar");
    await duzen(mt.s, "Yanıtı kaybolan bölüm yanıtı 320 px", "dialog[open]");
    await ekran(mt.s, "tamamla-yanit-kayboldu-320");
    await mt.s.unroute("**/panel/magaza/**");
    // Sorular da okunamadı: yeniden dokununca çözülür
    await zayifAc();
    dusen = await yanitiKaybet(mt.s, /kaynakBolumId/, true, true);
    await mt.s.click(secenek(a2));
    denetle((await hataYazar()) && (await varMi(mt.s, "[data-bolum-yanit-bekleyen]")), "sorular da okunamayınca soru kalır, yazılmış olabileceği yazar");
    await ekran(mt.s, "tamamla-yanit-belirsiz-320");
    await mt.s.unroute("**/panel/magaza/**");
    await mt.s.click(secenek(a2)).catch(() => {});
    denetle(await cevapli(), "bağlantı gelince yeniden dokunmak yeter");
    // Düzeltmenin yanıtı kayboldu: hangi bölümde kaldığı bilinmez, seçim gösterilmez
    await zayifAc();
    await mt.s.click(secenek(a2));
    await mt.s.waitForSelector(`[data-bolum-yaniti='${a2}']`, { timeout: 15_000 });
    await yanitiKaybet(mt.s, /okutmaIds/, true);
    await mt.s.click(secenek(a10));
    denetle((await hataYazar()) && !(await varMi(mt.s, "[data-bolum-yaniti]")) && (await varMi(mt.s, "[data-bolum-yanit-bekleyen]")), "yanıtı kaybolan düzeltme yanıtlanmış görünmez");
    await mt.s.unroute("**/panel/magaza/**");
    await mt.s.click(secenek(a2)).catch(() => {});
    denetle((await oturdu(async () => varMi(mt.s, `[data-bolum-yaniti='${a2}']`))) && (await bolumu()) === "Shelf A2", "yeniden seçilen bölüm yazılır");
    await b.belgeyiIptalEt(mudurKisi, zayif, "Wrong document");
    // Onaylanınca gelen okutma yazılmadı, sonra sayım yeniden açıldı: yetkili okutma ekranında da görür, personel görmez
    const yeniden = (await b.belgeAc(mudurKisi, SUBE, { tur: "sayim", kapsam: "tam", depo: v.depo })).id;
    await yolla(yeniden, 1, null);
    const bitti = await b.sayimiBitir(mudurKisi, yeniden);
    await b.kasaSonucuYaz(SUBE, { belge: yeniden, surum: bitti.surum, kasa: KASA, egitim: false, satirlar: [[v.urun[0], 1, 0, 0]], sayilmayanlar: [], kasadaYok: [], disarida: 0 });
    const onayli = await b.sayimiOnayla(mudurKisi, yeniden, { sayilmayanlar: "degistirme" });
    await yolla(yeniden, 7, null).catch(() => null);
    await b.kasaDurumuYaz(SUBE, { belge: yeniden, surum: onayli.surum, kasa: KASA, neden: "yeniden_hesap" });
    await b.saymayaDevam(mudurKisi, yeniden);
    await mt.s.goto(`${BASE}${SAYIM}/${yeniden}`, { waitUntil: "networkidle" });
    await hazir(mt.s);
    const acikKart = await metinOf(mt.s, "[data-yazilmayan-okutmalar]");
    denetle(/The count is open again/.test(acikKart) && acikKart.includes(URUNLER[0]) && /7$/.test(acikKart), `açık sayımda kart ("${acikKart.slice(0, 160)}")`);
    await mt.s.click("[data-yazilmayan-okutmalar] summary");
    denetle(await mt.s.isVisible("[data-yazilmayan-cihaz]"), "liste dokununca açılır");
    await duzen(mt.s, "Açık sayımda yazılmayan okutmalar 320 px", "[data-yazilmayan-okutmalar]");
    await ekran(mt.s, "yazilmayan-acik-sayim-320");
    await p.s.goto(`${BASE}${SAYIM}/${yeniden}`, { waitUntil: "networkidle" });
    await hazir(p.s);
    denetle(!(await varMi(p.s, "[data-yazilmayan-okutmalar]")), "personelin okutma ekranında kart yok");
    await b.belgeyiIptalEt(mudurKisi, yeniden, "Wrong document");
    await mt.baglam.close();

    console.log("7. Depo sayımı");
    const say = (await b.belgeAc({ id: v.mudur.id, name: v.mudur.name, role: v.mudur.role, branchId: SUBE }, SUBE, { tur: "sayim", kapsam: "tam", depo: v.depo })).id;
    await p.s.goto(`${BASE}${SAYIM}/${say}`, { waitUntil: "networkidle" });
    await hazir(p.s);
    denetle(/set to zero in the sections where you didn't scan it/.test(await metinOf(p.s, "[data-bolum-sayim-uyarisi]")), "sayımda uyarı cümlesi");
    await p.s.click("[data-bolum-secici]");
    await p.s.waitForSelector("dialog[open] [data-bolum-listesi]");
    await duzen(p.s, "Bölüm seçici 320 px", "dialog[open]");
    await p.s.click(`dialog[open] [data-bolum-secenegi='${a2}']`);
    await birak(p.s);
    for (let i = 0; i < 5; i++) await okut(p.s, kodOf(0));
    await bosKuyruk(p.s);
    await p.s.click("[data-sayim-ekrani] [data-sayim-bitir]");
    await p.s.waitForSelector("[data-okutulmayan-bolumler]", { timeout: 15_000 });
    const okutulmayan = await metinOf(p.s, "[data-okutulmayan-bolumler]");
    denetle(!/hasn't been sent yet/.test(await metinOf(p.s, "[data-bitir-penceresi]")), "gönderilen okutma bekliyor görünmez");
    denetle(/Shelf A10, Shelf B1/.test(okutulmayan) && !/\b(piece|product)s?\b/.test(okutulmayan), `bitişte okutulmayan bölümlerin yalnız adı ("${okutulmayan}")`);
    await duzen(p.s, "Bitir penceresi 320 px", "dialog[open]");
    await ekran(p.s, "bitir-320");
    await p.s.click("[data-bitir-onay]");
    await bekle(async () => (await sql`SELECT 1 FROM magaza_stok_belgeleri WHERE id = ${say} AND durum = 'kasada'`).length === 1, 15_000, "sayım bitmedi");
    const [{ surum }] = await sql<{ surum: number }[]>`SELECT surum FROM magaza_stok_belgeleri WHERE id = ${say}`;
    const bilinen = kasada.get(v.urun[0])!;
    await b.kasaSonucuYaz(SUBE, { belge: say, surum, kasa: KASA, egitim: false, satirlar: [[v.urun[0], bilinen, 5 - bilinen, 0]], sayilmayanlar: [[v.urun[1], 1], [v.urun[2], 1]], kasadaYok: [], disarida: 0 });
    await m.s.goto(`${BASE}${SAYIM}/${say}`, { waitUntil: "networkidle" });
    await m.s.waitForSelector("[data-bosalacak-bolumler]", { timeout: 15_000 });
    denetle(/Shelf A10: 1 product, 1 piece will be set to zero/.test(await metinOf(m.s, "[data-bosalacak-bolumler]")), "onayda sıfırlanacak bölüm adediyle");
    await m.s.click("[data-onay-paneli] input[value='degistirme']").catch(() => {});
    const kapali = () => m.s.evaluate(() => (document.querySelector("[data-onayla]") as HTMLButtonElement).disabled);
    denetle(await kapali(), "kutu işaretlenmeden Onayla kapalı");
    await ekran(m.s, "onay-1280");
    await m.s.click("[data-bolumler-bos]");
    // Bölümler dışındaki uyarılar ("Onaylamadan önce bakın") da işaretlenir
    await m.s.evaluate(() => document.querySelectorAll<HTMLInputElement>("[data-onay-isareti]:not(:checked)").forEach((x) => x.click()));
    denetle(!(await kapali()), "işaretlenince açılır");
    await m.s.click("[data-onayla]");
    await m.s.click("[data-onay-onay]");
    await bekle(async () => (await sql`SELECT 1 FROM magaza_stok_belgeleri WHERE id = ${say} AND durum = 'onaylandi'`).length === 1, 15_000, "sayım onaylanmadı");
    await uygula(v.depo, say);
    denetle(ayni(await defter(v.urun[0]), { "Shelf A2": 5 }), "sayılan ürünün bölümleri sayılandır");
    denetle(ayni(await defter(v.urun[1]), { "Shelf A10": 1 }), "sayılmayan ürünün bölümü değişmedi");

    console.log("8. Türkçe mağaza, bölümü olmayan depo (320 px)");
    const t = await oturumlu(v.tr, TELEFON);
    await t.s.goto(`${BASE}${BOLUMLER}?yer=${v.depoTr}`, { waitUntil: "networkidle" });
    denetle(/Henüz bölüm yok/.test(await metinOf(t.s, "main")), "boş ekran Türkçe");
    await t.s.click("[data-yeni-bolum]");
    await t.s.keyboard.type("Raf Ş1", { delay: 90 });
    await t.s.keyboard.press("Enter");
    await t.s.waitForSelector("[data-depo-bolumu]", { timeout: 15_000 });
    await duzen(t.s, "Bölümler (Türkçe) 320 px", "main", true);
    await ekran(t.s, "bolumler-tr-320");
    const kisiTr = { id: v.tr.id, name: v.tr.name, role: v.tr.role, branchId: SUBE_TR };
    const ac = async (depo: number) => (await b.belgeAc(kisiTr, SUBE_TR, { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Raf düzeni", depo })).id;
    await t.s.goto(`${BASE}${MK}/${await ac(v.depoTr)}`, { waitUntil: "networkidle" });
    await hazir(t.s);
    denetle(/Bölüm\s*Bölümsüz/.test(await metinOf(t.s, "[data-bolum-secici]")), "seçici Türkçe");
    await t.s.goto(`${BASE}${MK}/${await ac(v.bosDepoTr)}`, { waitUntil: "networkidle" });
    await hazir(t.s);
    denetle(await varMi(t.s, "[data-bolum-secici='yok']"), "bölümü olmayan depoda da seçici var, seçili bölüm yok");
    await t.s.click("[data-kamera-dugmesi]");
    await t.s.waitForSelector("[data-kamera-penceresi][data-durum='canli']", { timeout: 30_000 });
    await t.s.click("[data-kamera-secim]");
    const hazirlar = await t.s.evaluate(() => [...document.querySelectorAll("[data-kamera-secim-listesi] [data-yeni-bolum]")].map((x) => x.getAttribute("data-yeni-bolum")));
    denetle(ayni(hazirlar, ["1. bölüm", "2. bölüm", "3. bölüm"]), `kamerada hazır bölümler (${hazirlar.join(", ")})`);
    denetle((await sql`SELECT 1 FROM magaza_depo_bolumleri WHERE depo_id = ${v.bosDepoTr}`).length === 0, "seçilmeyen bölüm kaydedilmez");
    // Başka mağazanın deposu yok sayılır
    await t.s.goto(`${BASE}${BOLUMLER}?yer=${v.depo}`, { waitUntil: "networkidle" });
    denetle(!(await varMi(t.s, "[data-bolum-ekle-formu]")) && !/Shelf/.test(await metinOf(t.s, "main")), "başka mağazanın deposu açılmaz");

    console.log("9. Telefon düzeni: çok bölümlü depo, uzun adlar, yavaş ağ");
    const y = await oturumlu(v.mudur, { ...TELEFON, viewport: { width: 390, height: 844 } });
    for (const [kim, dil] of [[y, "İngilizce"], [t, "Türkçe"]] as const) {
      for (const width of [320, 390, 430]) {
        await kim.s.setViewportSize({ width, height: 844 });
        await kim.s.goto(`${BASE}${DEPOLAR}`, { waitUntil: "networkidle" });
        const satirlar = await kim.s.evaluate(() =>
          [...document.querySelectorAll("[data-depo-listesi] > li")].map((li) => {
            const k = li.getBoundingClientRect();
            const ad = li.querySelector("span")!.getBoundingClientRect();
            return { ad: li.querySelector("span")!.textContent, yukseklik: Math.round(ad.height), kesik: [...li.querySelectorAll("a, button")].some((d) => d.getBoundingClientRect().right > k.right + 0.5) };
          }),
        );
        denetle(satirlar.length > 0 && satirlar.every((x) => x.yukseklik <= 30 && !x.kesik), `Depolar (${dil}) ${width} px: ad tek satır, düğme kesilmiyor (${satirlar.map((x) => `${x.ad} ${x.yukseklik}px${x.kesik ? " KESİK" : ""}`).join(", ")})`);
        await ekran(kim.s, `depolar-${dil === "Türkçe" ? "tr" : "en"}-${width}`);
      }
    }
    // Ad, Enter, sonraki ad: ilki kaydedilirken yazılanlar sırayla kaydedilir
    await t.s.goto(`${BASE}${BOLUMLER}?yer=${v.depoTr}`, { waitUntil: "networkidle" });
    await yavaslat(t.s, 900);
    await t.s.click("[data-yeni-bolum]");
    for (const ad of ["Raf 2", "raf ş1", "Raf 3"]) {
      await t.s.keyboard.type(ad, { delay: 90 });
      await t.s.keyboard.press("Enter");
    }
    await t.s.keyboard.type("Raf 4", { delay: 90 });
    const adlarTr = async () => (await sql<{ ad: string }[]>`SELECT ad FROM magaza_depo_bolumleri WHERE depo_id = ${v.depoTr} ORDER BY id`).map((x) => x.ad);
    await bekle(async () => (await adlarTr()).length === 3, 10_000, "art arda adlar").catch(() => {});
    await t.s.waitForSelector("[data-bolum-hatasi]", { timeout: 5_000 }).catch(() => {});
    denetle(ayni(await adlarTr(), ["Raf Ş1", "Raf 2", "Raf 3"]), `kayıt sürerken yazılan adlar da eklendi (${(await adlarTr()).join(", ")})`);
    denetle(/raf ş1/.test(await metinOf(t.s, "[data-bolum-hatasi]")), "eklenemeyen ad hata satırında");
    denetle((await t.s.evaluate(() => (document.querySelector("[data-yeni-bolum]") as HTMLInputElement).value)) === "Raf 4", "yazılmakta olan ad silinmez");
    await t.s.unroute("**/panel/magaza/**");
    // Bağlantı koptu: üç ad da kaydedilemez, hiçbiri kaybolmaz
    await t.s.goto(`${BASE}${BOLUMLER}?yer=${v.depoTr}`, { waitUntil: "networkidle" });
    await t.baglam.setOffline(true);
    await t.s.click("[data-yeni-bolum]");
    for (const ad of ["Raf 5", "Raf 6", "Raf 7"]) {
      await t.s.keyboard.type(ad, { delay: 90 });
      await t.s.keyboard.press("Enter");
      // İlk eklenemeyen ad boş kutuya döner: sonraki ad onun üstüne yazılır
      await bekle(async () => (await metinOf(t.s, "[data-bolum-hatasi]")).includes(ad), 10_000, `${ad} hata satırında`);
      await t.s.fill("[data-yeni-bolum]", "");
    }
    await t.s.keyboard.type("Raf 5", { delay: 90 });
    await duzen(t.s, "Eklenemeyen adlar 430 px", "main", true);
    await ekran(t.s, "eklenemeyen-adlar");
    await t.baglam.setOffline(false);
    await t.s.keyboard.press("Enter");
    await bekle(async () => (await adlarTr()).includes("Raf 5"), 15_000, "Raf 5 eklenmedi");
    await bekle(async () => !(await metinOf(t.s, "[data-bolum-hatasi]")).includes("Raf 5"), 5_000, "Raf 5 listeden çıkmadı").catch(() => {});
    denetle(/^Raf 6: .*Raf 7: /.test(await metinOf(t.s, "[data-bolum-hatasi]")), `yalnız denenen ad çıkar, ötekiler kalır ("${await metinOf(t.s, "[data-bolum-hatasi]")}")`);
    await t.s.click("[data-yeniden-dene]:not([disabled])");
    await bekle(async () => (await adlarTr()).length === 6, 15_000, "yeniden denenen adlar").catch(() => {});
    denetle(ayni((await adlarTr()).slice(3), ["Raf 5", "Raf 6", "Raf 7"]), `Yeniden dene kalanların hepsini ekler (${(await adlarTr()).join(", ")})`);
    await bekle(async () => !(await varMi(t.s, "[data-eklenemeyenler]")), 5_000, "liste boşalmadı").catch(() => {});
    denetle(!(await varMi(t.s, "[data-eklenemeyenler]")), "eklenince liste boşalır");

    const bolumC = new Map((await sql<{ id: number; ad: string }[]>`SELECT id, ad FROM magaza_depo_bolumleri WHERE depo_id = ${v.depoCok}`).map((r) => [r.ad, r.id]));
    const kisiEn = { id: v.mudur.id, name: v.mudur.name, role: v.mudur.role, branchId: SUBE };
    const cok = (await b.belgeAc(kisiEn, SUBE, { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Placing", depo: v.depoCok })).id;
    await y.s.setViewportSize({ width: 390, height: 844 });
    await y.s.goto(`${BASE}${MK}/${cok}`, { waitUntil: "networkidle" });
    await hazir(y.s);
    await birak(y.s);
    await okut(y.s, kodOf(0));
    await bosKuyruk(y.s);
    denetle(/No section/.test(await metinOf(y.s, "[data-son-okutmalar]")), "bölümsüz okutmanın satırı No section yazar");
    const secBolum = async (id: number) => {
      await y.s.click("[data-bolum-secici]");
      await y.s.click(`dialog[open] [data-bolum-secenegi='${id}']`);
      await birak(y.s);
    };
    await secBolum(bolumC.get("Shelf C1")!);
    for (const i of [0, 1, 2]) await okut(y.s, kodOf(i));
    // Liste seyrek yenilenir; pencere hemen açılınca da sayı sunucudaki
    await y.s.waitForSelector(`[data-belge-bolumu='${bolumC.get("Shelf C1")}'] [data-baska-bolume]`, { timeout: 15_000 });
    await y.s.click(`[data-belge-bolumu='${bolumC.get("Shelf C1")}'] [data-baska-bolume]`);
    await y.s.click(`dialog[open] [data-bolum-secenegi='${bolumC.get("Shelf C2")}']`);
    await bekle(async () => /^3 products scanned into Shelf C1/.test(await metinOf(y.s, "[data-bolum-tasi-metni]")), 3_000, "taşınacak ürün sayısı").catch(() => {});
    denetle(/^3 products scanned into Shelf C1 in this document go to Shelf C2/.test(await metinOf(y.s, "[data-bolum-tasi-metni]")), `taşıma cümlesi bütün ürünleri sayar ("${await metinOf(y.s, "[data-bolum-tasi-metni]")}")`);
    await new Promise((r) => setTimeout(r, 400));
    denetle(await gorunurMu(y.s, "[data-bolum-tasi-metni]"), "taşıma cümlesi 17 bölümde de ekranda");
    await duzen(y.s, "Başka bölüme al 390 px", "dialog[open]");
    await ekran(y.s, "baska-bolume-390");
    await yavaslat(y.s, 900);
    await y.s.click("[data-bolum-tasi-onay]");
    await y.s.waitForSelector("[data-bolum-tasi-durumu]", { timeout: 3_000 }).catch(() => {});
    denetle((await gorunurMu(y.s, "[data-bolum-tasi-durumu]")) && (await y.s.evaluate(() => [...document.querySelectorAll("dialog[open] [data-bolum-secenegi]")].every((x) => (x as HTMLButtonElement).disabled))), "değişirken liste kapalı, ne olduğu yazılı");
    await bekle(async () => !(await varMi(y.s, "[data-bolum-tasi]")), 15_000, "taşıma bitmedi");
    await y.s.unroute("**/panel/magaza/**");
    denetle(ayni(await okutmalar(cok, v.urun), { "0:Shelf C2": 1, "0:yok": 1, "1:Shelf C2": 1, "2:Shelf C2": 1 }), "hepsi taşındı");
    // Çevrimdışı "Change section": neden ekranda, seçilmiş görünen bölüm yok
    await y.baglam.setOffline(true);
    await birak(y.s);
    await okut(y.s, kodOf(1));
    await y.s.click("[data-bolumu-degistir]");
    await y.s.click(`dialog[open] [data-bolum-secenegi='${bolumC.get("Shelf C3")}']`);
    await y.s.waitForSelector("[data-bolum-tasi-hatasi]", { timeout: 15_000 });
    denetle((await gorunurMu(y.s, "[data-bolum-tasi-hatasi]")) && !(await varMi(y.s, "dialog[open] [data-bolum-secenegi][aria-pressed='true']")), "değişmeyen bölümde hata ekranda, işaret kalkar");
    await ekran(y.s, "bolumu-degistir-hata-390");
    await y.s.keyboard.press("Escape");
    await y.baglam.setOffline(false);
    await y.s.evaluate(() => window.dispatchEvent(new Event("online")));
    await bosKuyruk(y.s);
    // Uzun ad: sayfada, satırda ve kamerada sonuna kadar
    await secBolum(bolumC.get(UZUN[1])!);
    await okut(y.s, kodOf(2));
    denetle((await metinOf(y.s, "[data-okutma-bolumu]")) === UZUN[1] && !(await kesikMi(y.s, "[data-okutma-bolumu]")), "okutma satırında uzun bölüm adı kesilmez");
    await y.s.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await new Promise((r) => setTimeout(r, 300));
    denetle(await gorunurMu(y.s, "[data-bolum-secici]"), "sayfa kaydırılınca şimdiki bölüm ekranda");
    await ekran(y.s, "okutma-kaydirilmis-390");
    await bosKuyruk(y.s);
    for (const width of [390, 320]) {
      await y.s.setViewportSize({ width, height: 844 });
      await y.s.goto(`${BASE}${MK}/${cok}`, { waitUntil: "networkidle" });
      await hazir(y.s);
      await y.s.click("[data-kamera-dugmesi]");
      await y.s.waitForSelector("[data-kamera-penceresi][data-durum='canli']", { timeout: 30_000 });
      denetle((await metinOf(y.s, "[data-kamera-secim]")).includes(UZUN[1]) && !(await kesikMi(y.s, "[data-kamera-secim]")), `kamera düğmesinde uzun ad kesilmez (${width} px)`);
      denetle((await metinOf(y.s, "[data-kamera-satir-yeri]")) === UZUN[1] && !(await kesikMi(y.s, "[data-kamera-satir-yeri]")), `kameranın satırında uzun ad kesilmez (${width} px)`);
      await ekran(y.s, `kamera-uzun-ad-${width}`);
    }
    await y.s.click("[data-kamera-secim]");
    await y.s.waitForSelector("[data-kamera-secim-listesi]");
    await new Promise((r) => setTimeout(r, 200));
    denetle(await y.s.evaluate(() => document.activeElement?.getAttribute("aria-pressed") === "true" && !!document.activeElement.closest("[data-kamera-secim-listesi]")), "kameranın bölüm listesi odağı seçili bölüme alır");
    denetle(await y.s.evaluate(() => !!document.querySelector("[data-kamera-kapat]")!.closest("[inert]") && !!document.querySelector("[data-kamera-secim]")!.closest("[inert]")), "listenin arkası kullanılamaz");
    await y.s.keyboard.press("Escape");
    await new Promise((r) => setTimeout(r, 200));
    denetle(await y.s.evaluate(() => document.activeElement?.hasAttribute("data-kamera-secim") === true), "liste kapanınca odak düğmesine döner");

    // Belge başka cihazda tamamlandı: ret ekranın dilinde
    await y.s.setViewportSize({ width: 390, height: 844 });
    await y.s.goto(`${BASE}${MK}/${cok}`, { waitUntil: "networkidle" });
    await hazir(y.s);
    await y.s.click("[data-bolumu-degistir]");
    await y.s.waitForSelector(`dialog[open] [data-bolum-secenegi='${bolumC.get("Shelf C4")}']`);
    await b.belgeyiTamamla(kisiEn, cok);
    await y.s.click(`dialog[open] [data-bolum-secenegi='${bolumC.get("Shelf C4")}']`);
    await y.s.waitForSelector("[data-bolum-tasi-hatasi]", { timeout: 15_000 });
    const ret = await metinOf(y.s, "[data-bolum-tasi-hatasi]");
    denetle(ret.length > 0 && !/[çğışöüÇĞİŞÖÜ]/.test(ret) && !/belge|okutma/i.test(ret), `kapanan belgede ret İngilizce ("${ret}")`);
    // Uzun adlı iki bölümde duran ürün: Tamamla'nın düğmeleri karttan taşmaz, adın sonu okunur
    for (const ad of UZUN) await sql`INSERT INTO magaza_stok_bolum_hareketleri (branch_id, bolum_id, urun_id, miktar, belge_id, an) VALUES (${SUBE}, ${bolumC.get(ad)!}, ${v.urun[0]}, 4, ${cok}, now())`;
    const uzunCikis = (await b.belgeAc(kisiEn, SUBE, { tur: "cikis", neden: "hasar", depo: v.depoCok })).id;
    await y.s.goto(`${BASE}${CIKIS}/${uzunCikis}`, { waitUntil: "networkidle" });
    await hazir(y.s);
    await birak(y.s);
    await okut(y.s, kodOf(0));
    await bosKuyruk(y.s);
    for (const width of [390, 320]) {
      await y.s.setViewportSize({ width, height: 844 });
      await y.s.goto(`${BASE}${CIKIS}/${uzunCikis}`, { waitUntil: "networkidle" });
      await hazir(y.s);
      await y.s.click("[data-fis-eylemleri-ekran] [data-fis-tamamla]");
      await y.s.waitForSelector("[data-bolum-sorulari]", { timeout: 15_000 });
      if (width === 390) {
        // Seçilen düğme işaretiyle daha geniştir; 320'de ürün artık bölümlü olurdu, orada seçilmemiş hâli ölçülür
        const sigar = await y.s.evaluate(() => {
          const k = document.querySelector("[data-bolum-sorulari]")!.getBoundingClientRect();
          return [...document.querySelectorAll("[data-bolum-yanit-secenegi]")].map((d) => ({ sag: Math.round(d.getBoundingClientRect().right), kart: Math.round(k.right) }));
        });
        denetle(sigar.length === 2 && sigar.every((x) => x.sag <= x.kart), `bölüm düğmeleri kartın içinde (${width} px; ${JSON.stringify(sigar)})`);
      } else {
        await y.s.click(`[data-bolum-yanit-secenegi='${bolumC.get(UZUN[1])}']`);
        await y.s.waitForSelector("[data-bolum-yaniti]", { timeout: 15_000 });
        const govde = await y.s.evaluate(() => {
          const k = document.querySelector("[data-bolum-sorulari]")!.getBoundingClientRect();
          const tasan = [...document.querySelectorAll("dialog[open], dialog[open] *")].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== "visible" && e.clientWidth > 1);
          return { sag: [...document.querySelectorAll("[data-bolum-yanit-secenegi]")].every((d) => d.getBoundingClientRect().right <= k.right), tasan: tasan.length };
        });
        denetle(govde.sag && govde.tasan === 0, `seçili düğme de kartın içinde, pencere yana kaymaz (${width} px; ${JSON.stringify(govde)})`);
      }
      await duzen(y.s, `Tamamla sorusu ${width} px`, "dialog[open]");
      await ekran(y.s, `tamamla-uzun-ad-${width}`);
    }

    console.log("10. Bölüm sayfasında eksi Bölümsüz");
    await sql`UPDATE magaza_stok_ozetleri SET depo_bakiyeleri = ${sql.json([[v.depo, v.urun[0], 3], [v.depo, v.urun[1], 1], [v.depo, v.urun[2], 10]])} WHERE branch_id = ${SUBE} AND NOT egitim`;
    await m.s.goto(`${BASE}${BOLUMLER}?yer=${v.depo}`, { waitUntil: "networkidle" });
    denetle(/2 products, 8 pieces/.test(await metinOf(m.s, "[data-bolumsuz]")) && /move the product from the right section to No section/.test(await metinOf(m.s, "[data-bolumsuz]")), "toplam artıyken de eksi ürün için uyarı");
    await m.s.goto(`${BASE}/panel/magaza/stok?yer=${v.depo}&bolum=yok`, { waitUntil: "networkidle" });
    denetle(/move the product from the right section to No section/.test(await metinOf(m.s, "[data-stok-satiri][data-durum='eksi'] [data-bolumsuz-eksi]")) && !(await varMi(m.s, "[data-stok-satiri][data-durum='kalan'] [data-bolumsuz-eksi]")), "stok özetinde Bölümsüz seçiliyken eksi ürün çözümüyle");

    console.log("11. Bölümler arası taşıma");
    const TASIMA = "/panel/magaza/bolumler-arasi";
    const listeHazir = (s: Sayfa) => s.waitForSelector("[data-bolumler-arasi][data-hazir] [data-tasima-urunu]", { timeout: 15_000 });
    await m.s.click("[data-stok-satiri][data-durum='eksi'] a[data-bolumsuz-eksi]");
    await m.s.waitForSelector("[data-onarim]", { timeout: 15_000 });
    denetle(new RegExp(`depo=${v.depo}&hedef=yok&urun=${v.urun[0]}&adet=2$`).test(m.s.url()), "eksi Bölümsüz'ün bağlantısı ürünü ve eksik adedi taşır");
    denetle(/the sections show 2 more than the stockroom has/.test(await metinOf(m.s, "[data-onarim]")), "yalnız hangi bölümden alındığı sorulur");
    await ekran(m.s, "tasima-onarim-1280");
    const duzeltme = m.s.url();
    // En uzun bölüm adlı düğmeler dar ekranda (çok bölümlü depo; kasanın dağılımında o depo yok)
    await m.s.setViewportSize({ width: 320, height: 640 });
    await m.s.goto(`${BASE}${TASIMA}?depo=${v.depoCok}&hedef=yok&urun=${v.urun[0]}&adet=8`, { waitUntil: "networkidle" });
    await m.s.waitForSelector("[data-onarim-bolumu]", { timeout: 15_000 });
    denetle(/door lower · 4.*door upper · 4/.test(await metinOf(m.s, "[data-onarim]")), "düğmelerde en uzun bölüm adları");
    await duzen(m.s, "Eksi Bölümsüz'ün düzeltmesi 320 px", "[data-bolumler-arasi]");
    await m.s.evaluate(() => document.querySelector("[data-onarim]")?.scrollIntoView({ block: "center" }));
    await ekran(m.s, "tasima-onarim-320");
    await m.s.setViewportSize({ width: 1280, height: 900 });
    await m.s.goto(duzeltme, { waitUntil: "networkidle" });
    await m.s.waitForSelector("[data-onarim-bolumu]", { timeout: 15_000 });
    await m.s.click(`[data-onarim-bolumu='${a2}']`);
    await listeHazir(m.s);
    denetle((await ozellikOf(m.s, "[data-tasima-listesi]", "data-tasima-listesi")) === "1" && (await ozellikOf(m.s, "[data-tasima-urunu]", "data-secili")) === "2", "listede yalnız o ürün, eksik adet seçili");
    // Sunucu yazar, yanıt kaybolur; sayfa yenilenir ve yeniden denenir
    await m.s.evaluate(() => {
      const asil = window.fetch;
      window.fetch = async (...a) => {
        const r = await asil(...a);
        if ((a[1]?.method ?? "GET") !== "POST") return r;
        window.fetch = asil;
        throw new TypeError("Failed to fetch");
      };
    });
    await m.s.click("[data-tasi]");
    await m.s.waitForSelector("[data-bekleyen-tasima]", { timeout: 15_000 });
    await m.s.goto(duzeltme, { waitUntil: "networkidle" });
    await m.s.click("[data-tasimayi-yinele]");
    await m.s.waitForSelector("[data-tasima-bilgisi]", { timeout: 15_000 });
    denetle((await metinOf(m.s, "[data-tasima-bilgisi]")) === "2 moved" && ayni(await defter(v.urun[0]), { "Cage left wall by the loading door lower": 4, "Cage left wall by the loading door upper": 4, "Shelf A2": 3 }), "yanıtı kaybolan düzeltme bir kez yazıldı, eksi Bölümsüz düzeldi");
    await m.s.waitForSelector("p[data-onarim]", { timeout: 15_000 });
    denetle(/there is nothing to fix/.test(await metinOf(m.s, "[data-onarim]")) && !(await varMi(m.s, "[data-onarim-bolumu]")), "düzelen ürün yeniden sorulmaz");
    await m.s.selectOption("[data-tasima-yeri='nereden']", String(a2));
    await listeHazir(m.s);
    denetle(!(await varMi(m.s, "[data-tasima-urunu][data-secili]")), "düzeltmeden sonra ürün kendiliğinden seçilmez");

    // Aynı bağlantıyla yeniden: sayfalar arasında yalnız bağlantılarla gezilir. Next son sayfaları gizli tutar, yalnız görünen okunur
    const gorunen = (q: string) => m.s.evaluate((x) => [...document.querySelectorAll(x)].filter((e) => e.checkVisibility()).map((e) => e.textContent ?? "").join("|"), q);
    const gorun = (q: string) => m.s.waitForSelector(`${q} >> visible=true`, { timeout: 15_000 });
    const tikla = (q: string) => m.s.click(`${q} >> visible=true`, { timeout: 15_000 });
    const depodaki = (n: number) => sql`UPDATE magaza_stok_ozetleri SET depo_bakiyeleri = ${sql.json([[v.depo, v.urun[0], n], [v.depo, v.urun[1], 1], [v.depo, v.urun[2], 10]])} WHERE branch_id = ${SUBE} AND NOT egitim`;
    await depodaki(2);
    await m.s.goto(`${BASE}/panel/magaza/stok?yer=${v.depo}&bolum=yok`, { waitUntil: "networkidle" });
    for (const [tur, kalan] of [[1, 2], [2, 1]] as const) {
      await tikla("[data-stok-satiri][data-durum='eksi'] a[data-bolumsuz-eksi]");
      await gorun("[data-onarim-bolumu]");
      denetle(/show 1 more/.test(await gorunen("[data-onarim]")) && !(await gorunen("[data-tasima-bilgisi]")), `${tur}. gelişte eksik sorulur, eski sonuç yazmaz`);
      await tikla(`[data-onarim-bolumu='${a2}']`);
      await gorun("[data-tasima-urunu][data-secili='1']");
      await tikla("[data-tasi]");
      await gorun("[data-tasima-bilgisi]");
      denetle((await defter(v.urun[0]))["Shelf A2"] === kalan, `${tur}. düzeltme yazıldı`);
      await tikla("[data-geri]");
      await gorun("[data-bolum-satirlari]");
      if (tur === 2) break;
      await depodaki(1);
      // Deponun sayfası eksi ürünü yeniden okusun diye listeden girilir
      await tikla(`a[href='${DEPOLAR}']`);
      // Depolar'ın bağlantısı: Bölümler'deki yer düğmesi aynı adrestedir
      await tikla(`a[data-depo-bolumleri][href='${BOLUMLER}?yer=${v.depo}']`);
      await tikla("[data-eksi-urunler]");
    }
    await depodaki(0);
    await m.s.goBack();
    await gorun("[data-onarim-bolumu]");
    denetle(/show 1 more/.test(await gorunen("[data-onarim]")), "geri düğmesiyle dönünce yeni eksik sorulur");
    await depodaki(1);

    // Uzun ürün adı: süzgecin düğmesi dar ekranda alt satıra iner
    await sql`UPDATE perakende_urunler SET ad = 'Cotton Satin Duvet Cover Set King Size Dusty Rose' WHERE id = ${v.urun[0]}`;
    await m.s.setViewportSize({ width: 320, height: 640 });
    await m.s.goto(`${BASE}${TASIMA}?depo=${v.depo}&kaynak=${a2}&urun=${v.urun[0]}`, { waitUntil: "networkidle" });
    await listeHazir(m.s);
    denetle(/Dusty Rose/.test(await metinOf(m.s, "[data-yalniz-urun]")), "yalnız o ürün, uzun adıyla");
    await duzen(m.s, "Uzun ürün adı 320 px", "[data-bolumler-arasi]");
    await ekran(m.s, "tasima-uzun-ad-320");
    await sql`UPDATE perakende_urunler SET ad = ${URUNLER[0]} WHERE id = ${v.urun[0]}`;
    await m.s.setViewportSize({ width: 1280, height: 900 });
    await m.s.goto(`${BASE}${TASIMA}?depo=999999&kaynak=yok`, { waitUntil: "networkidle" });
    denetle((await varMi(m.s, "[data-depo-secilemez]")) && !(await varMi(m.s, "[data-tasima-urunu]")), "seçilemeyen deponun bağlantısı başka deponun malını açmaz");

    // Personel: transfer listesinden; deponun bölümü değişir, okutma ve seçim
    await p.s.goto(`${BASE}/panel/magaza/depo-transferi`, { waitUntil: "networkidle" });
    await p.s.click("[data-bolumler-arasi-ac]");
    await p.s.waitForSelector("[data-bolumler-arasi][data-hazir]", { timeout: 15_000 });
    await p.s.selectOption("[data-tasima-deposu]", String(v.depo));
    await listeHazir(p.s);
    await p.s.selectOption("[data-tasima-yeri='nereye']", String(b1));
    await p.s.click("[data-kip-sec='bir']");
    await birak(p.s);
    for (let i = 1; i <= 2; i++) {
      await p.s.keyboard.type(kodOf(2), { delay: 5 });
      await p.s.keyboard.press("Enter");
      await p.s.waitForSelector(`[data-tasima-urunu='${v.urun[2]}'][data-secili='${i}']`, { timeout: 10_000 });
    }
    denetle((await metinOf(p.s, "[data-son-okutulan]")) === "Table Runner Linen · To move: 2", "\"1 piece\" ile okutulan ürünün adedi bir artar (Bölümsüz'den), son okutulan çubukta yazar");
    await duzen(p.s, "Bölümler arası taşıma 320 px", "[data-bolumler-arasi]");
    await ekran(p.s, "tasima-320");
    // Kaynakta olmayan ürün: nerede olduğu
    await p.s.keyboard.type(kodOf(1), { delay: 5 });
    await p.s.keyboard.press("Enter");
    await p.s.waitForSelector("[data-burada-yok]", { timeout: 15_000 });
    denetle(/Bath Towel Grey is not in the place you chose/.test(await metinOf(p.s, "[data-burada-yok]")) && /Shelf A10 1/.test(await metinOf(p.s, "[data-burada-yok]")), `kaynakta olmayan ürünün yeri yazar ("${await metinOf(p.s, "[data-burada-yok]")}")`);
    await duzen(p.s, "Kaynakta olmayan ürün 320 px", "[data-bolumler-arasi]");
    // Bağlantı kesikken taşı: yalnız yeniden dene; yenilenince de; bir kez yazılır
    await p.s.click(`[data-tasima-urunu='${v.urun[2]}'] [data-tumu]`);
    await p.baglam.setOffline(true);
    await p.s.click("[data-tasi]");
    await p.s.waitForSelector("[data-bekleyen-tasima]", { timeout: 15_000 });
    denetle(!(await varMi(p.s, "[data-tasi]")) && /No section → Shelf B1: 1 product, 10 pieces/.test(await metinOf(p.s, "[data-bekleyen-tasima]")), `yanıt gelmeyince yalnız "Try again" ("${await metinOf(p.s, "[data-bekleyen-tasima]")}")`);
    await duzen(p.s, "Yanıtı gelmeyen taşıma 320 px", "[data-bekleyen-tasima]");
    await ekran(p.s, "tasima-bekleyen-320");
    await p.baglam.setOffline(false);
    await p.s.goto(`${BASE}${TASIMA}?depo=${v.depo}&kaynak=yok`, { waitUntil: "networkidle" });
    await p.s.waitForSelector("[data-bekleyen-tasima]", { timeout: 15_000 });
    await p.s.click("[data-tasimayi-yinele]");
    await p.s.waitForSelector("[data-tasima-bilgisi]", { timeout: 15_000 });
    denetle((await metinOf(p.s, "[data-tasima-bilgisi]")) === "10 moved" && ayni(await defter(v.urun[2]), { "Shelf B1": 10 }), "bağlantı gelince bir kez yazıldı");

    // Kasayı bekleyen belgenin ürünü seçilemez; öteki ürün taşınır
    const kisiP = { id: v.personel.id, name: v.personel.name, role: v.personel.role, branchId: SUBE };
    const bekleyenMk = (await b.belgeAc(kisiP, SUBE, { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Shelf", depo: v.depo, bolum: b1 })).id;
    const simdi = new Date().toISOString();
    await b.okutmalariYaz(kisiP, bekleyenMk, { cihaz: "e2e-bolum-tel-1", cihazAdi: null, gonderim: simdi, olaylar: [{ id: randomUUID(), zaman: simdi, adet: 1, urunId: v.urun[0] }] });
    await b.belgeyiTamamla(kisiEn, bekleyenMk);
    await m.s.goto(`${BASE}${TASIMA}?depo=${v.depo}&kaynak=${a2}`, { waitUntil: "networkidle" });
    await listeHazir(m.s);
    denetle(/^1 document is waiting for the till/.test(await metinOf(m.s, "[data-kasayi-bekleyen]")) && (await m.s.evaluate(() => [...document.querySelectorAll("[data-tasima-urunu] button, [data-tasima-urunu] input")].every((x) => (x as HTMLButtonElement).disabled))), "kasayı bekleyen belgenin ürünü seçilemez, şerit yazar");
    await ekran(m.s, "tasima-kasa-bekliyor-1280");
    await m.s.goto(`${BASE}${TASIMA}?depo=${v.depo}&kaynak=${b1}&hedef=${a10}`, { waitUntil: "networkidle" });
    await listeHazir(m.s);
    await m.s.fill("[data-tasima-ara]", "towel");
    await bekle(async () => !(await varMi(m.s, "[data-tasima-urunu]")), 5_000, "arama");
    await m.s.fill("[data-tasima-ara]", "linen");
    await m.s.click("[data-hepsini-sec]");
    denetle((await metinOf(m.s, "[data-secilen]")) === "Selected: 1 product, 10 pieces", "arama ve hepsini seç");
    await m.s.click("[data-tasi]");
    await m.s.waitForSelector("[data-tasima-bilgisi]", { timeout: 15_000 });
    denetle(ayni(await defter(v.urun[2]), { "Shelf A10": 10 }), "öteki ürün taşındı");
    await b.belgeyiGeriCek(kisiEn, bekleyenMk, "e2e").catch(async () => void (await sql`UPDATE magaza_stok_belgeleri SET durum = 'iptal' WHERE id = ${bekleyenMk}`));

    // Depoda sayım açıkken taşınmaz
    const acikSayim = (await b.belgeAc(kisiEn, SUBE, { tur: "sayim", kapsam: "tam", depo: v.depo })).id;
    await m.s.goto(`${BASE}${TASIMA}?depo=${v.depo}&kaynak=${a10}&hedef=${b1}`, { waitUntil: "networkidle" });
    await listeHazir(m.s);
    denetle(/A count is open: move stock after the count/.test(await metinOf(m.s, "[data-bolumler-arasi]")) && (await m.s.evaluate(() => (document.querySelector("[data-hepsini-sec]") as HTMLButtonElement).disabled)), "sayım açıkken seçilemez");
    await b.belgeyiIptalEt(kisiEn, acikSayim, "e2e");

    // Bir kategorinin hepsi taşınınca kalanlar listelenir; geri alma malı yerine koyar
    await sql`UPDATE perakende_urunler SET kategori_yolu = 'Kitchen' WHERE id = ${v.urun[2]}`;
    await m.s.goto(`${BASE}${TASIMA}?depo=${v.depo}&kaynak=${a10}&hedef=${b1}`, { waitUntil: "networkidle" });
    await listeHazir(m.s);
    await m.s.click("[data-suz]");
    await m.s.selectOption("[data-tasima-kategori]", "Kitchen");
    await m.s.click("[data-hepsini-sec]");
    await m.s.click("[data-tasi]");
    await m.s.waitForSelector("[data-tasima-bilgisi]", { timeout: 15_000 });
    await bekle(async () => (await ozellikOf(m.s, "[data-tasima-listesi]", "data-tasima-listesi")) === "1" && (await varMi(m.s, `[data-tasima-urunu='${v.urun[1]}']`)), 10_000, "biten kategoriden sonra kalan ürünler");
    denetle((await metinOf(m.s, "[data-tasima-ozeti]")) === "Shelf A10 → Shelf B1: 1 product, 10 pieces" && ayni(await defter(v.urun[2]), { "Shelf B1": 10 }), "kategori taşındı, kalan ürün listede, nereden nereye yazar");
    await m.s.click("[data-tasimayi-geri-al]:not([disabled])");
    await bekle(async () => ayni(await defter(v.urun[2]), { "Shelf A10": 10 }), 15_000, "geri alma");
    denetle(true, "taşıma geri alındı");

    // Dolu bölümün arşiv reddinden taşıma ekranı; transfer formu dolu gelir; Türkçe mağaza
    await m.s.goto(`${BASE}${BOLUMLER}?yer=${v.depo}`, { waitUntil: "networkidle" });
    await m.s.click(`[data-depo-bolumu='${a10}'] [data-bolum-arsiv]`);
    await m.s.waitForSelector("[data-hepsini-tasi]", { timeout: 15_000 });
    await duzen(m.s, "Arşiv reddi 1280 px", "[data-bolum-satirlari]");
    await m.s.click("[data-hepsini-tasi]");
    await listeHazir(m.s);
    denetle((await m.s.evaluate(() => (document.querySelector("[data-tasima-yeri='nereden']") as HTMLSelectElement).value)) === String(a10), "arşiv reddi ekranı o bölümle açar");
    await m.s.goto(`${BASE}/panel/magaza/depo-transferi/yeni?hedefDepo=${v.depo}&bolum=${b1}`, { waitUntil: "networkidle" });
    denetle((await m.s.evaluate((x) => [...document.querySelectorAll("main select")].some((e) => (e as HTMLSelectElement).value === x), String(b1))) && /Back room/.test(await metinOf(m.s, "main")), "transfer formu adresteki depo ve bölümle dolu");
    await t.s.setViewportSize({ width: 320, height: 640 });
    await t.s.goto(`${BASE}${TASIMA}`, { waitUntil: "networkidle" });
    denetle(/Nereden/.test(await metinOf(t.s, "main")) && /Burada taşınacak ürün yok/.test(await metinOf(t.s, "main")), "Türkçe mağazada ekran Türkçe");
    await duzen(t.s, "Bölümler arası taşıma (Türkçe) 320 px", "[data-bolumler-arasi]", true);
    await ekran(t.s, "tasima-tr-320");
    for (const x of [m, p, t, y]) await x.baglam.close();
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
