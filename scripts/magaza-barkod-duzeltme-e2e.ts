/**
 * Yanlış okutulan barkodu düzeltmenin gerçek tarayıcı denemesi (docs/MAGAZA-STOK.md §4 › Barkodu düzeltme). Panelin derlenmiş hali
 * (`next build`) kendi portunda ve kendi veritabanında açılır; belge ve başka telefonun okutmaları veri katmanıyla yazılır.
 *
 * 1. İki dilde (İngilizce ve Türkçe mağaza) ve üç genişlikte (320, 390, 1280 px): mal kabulde koli kodu başka telefondan 7, doğru ürün
 *    3 kez okutulmuş. "Okutulan ürünler"den Barkodu düzelt açılır, ürün klavye gibi okuyucuyla okutulur: okutma belgeye değil
 *    pencereye yazılır, önizleme "3 yerine 10" der. Onaylanınca bilinmeyen satır ve Tamamla'nın engeli kalkar, bölüm ve toplam aynı
 *    kalır; geri alınca 7 bilinmeyen ve 3 ürün geri gelir. Yatay taşma yok, dokunmatik hedefler en az 44 px.
 * 2. Ad ve stok koduyla arama: arşivdeki ve metreyle satılan ürün nedeniyle görünür, seçilemez. Kamerayla da seçilir.
 * 3. Bağlantı kesikken: bekleyen okutma varken önizleme durur, bağlantı gelince önce o gider.
 * 4. Düzeltme yazılıp yanıtı kaybolunca yeniden denenir: bir kez işler.
 * 5. Son okutmalar'dan düzeltilir: satır ürünün adını ve okutulan kodu yazar; okutması geri alınınca ürünün toplamı azalır, aynı kodun
 *    yeni okutması yeniden bilinmeyen satırdır.
 * 6. Okutmaya kapalı belgede düğme yok, düzeltmeler salt okunur yazar; incelemedeki sayımda önce sayımın yeniden açılması gerektiği
 *    yazar.
 * 7. Belgeye listeden girilmiş ve tarayıcının kendi algılayıcısı yok (iPhone gibi): kamera sayfayı yeniler, aynı pencere kendi
 *    kamerasıyla yeniden açılır; okutulan ürün belgeye yazılmaz. Geri almanın yanıtı kaybolunca ekran geri alındığını yazar.
 * 8. Katalogda olan ama yanlış okutulmuş ürün, iki dilde ve üç genişlikte: tek satırda yazılmış 10 adedin 4'ü doğru ürüne geçer.
 *    Adet kutusu odaktayken okutulan barkod kutuya yazılmaz; önizleme iki ürünün de adedini söyler; belgenin ve bölümün toplamı
 *    değişmez; geri alınca 10 ve 3 geri gelir. Ürün aranırken adet değiştirilirse kutudaki adet geçer.
 * 9. Okutmalar iki bölümdeyken bir kısmı geçecekse bölüm sorulur, hepsi geçecekse sorulmaz. Son okutmalar'dan açılınca o okutmanın
 *    adedi hazır gelir. Kamera sayfayı yenileyince pencere aynı ürün, adet ve bölümle geri gelir.
 *
 *   createdb lm_duzelt_e2e
 *   DATABASE_URL=postgres://localhost/lm_duzelt_e2e npx tsx scripts/predeploy.ts
 *   DATABASE_URL=postgres://localhost/lm_duzelt_e2e npx next build
 *   NODE_PATH=<playwright'ın node_modules'ü> E2E_DATABASE_URL=postgres://localhost/lm_duzelt_e2e npx tsx scripts/magaza-barkod-duzeltme-e2e.ts
 *
 * Seçenekler (ortam): E2E_PORT (3934), E2E_EKRAN (ekran görüntülerinin klasörü), E2E_YALNIZ (yalnız bu
 * senaryolar, ör. "1,8"; yan yana koşan iki deneme ayrı port ister). Playwright panelin bağımlılığı değil.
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
const PORT = Number(process.env.E2E_PORT ?? 3934);
const BASE = `http://localhost:${PORT}`;
const EKRAN = process.env.E2E_EKRAN?.trim() || null;
const KASA = "KASA-e2e-duzeltme";
const YALNIZ = (process.env.E2E_YALNIZ ?? "").split(",").map(Number).filter(Boolean);
const kosulur = (senaryo: number) => !YALNIZ.length || YALNIZ.includes(senaryo);

interface Yol {
  request(): { method(): string };
  fetch(): Promise<unknown>;
  abort(): Promise<void>;
  continue(): Promise<void>;
}
interface Oge {
  boundingBox(): Promise<{ width: number; height: number } | null>;
  isVisible(): Promise<boolean>;
  evaluate<T>(f: (e: Element) => T): Promise<T>;
}
interface Sayfa {
  goto(url: string): Promise<unknown>;
  evaluate<T, A = undefined>(f: (a: A) => T | Promise<T>, a?: A): Promise<T>;
  waitForFunction<A>(f: (a: A) => unknown, a?: A, o?: Record<string, unknown>): Promise<unknown>;
  waitForSelector(s: string, o?: Record<string, unknown>): Promise<unknown>;
  click(s: string, o?: Record<string, unknown>): Promise<void>;
  fill(s: string, v: string): Promise<void>;
  selectOption(s: string, v: string): Promise<unknown>;
  keyboard: { type(t: string, o?: { delay?: number }): Promise<void>; press(k: string): Promise<void> };
  screenshot(o: Record<string, unknown>): Promise<unknown>;
  addInitScript(s: string): Promise<void>;
  route(desen: string, f: (r: Yol) => void): Promise<void>;
  unroute(desen: string): Promise<void>;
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
}

const hatalar: string[] = [];
let gecen = 0;
function denetle(kosul: unknown, metin: string): void {
  if (kosul) gecen++;
  else hatalar.push(metin);
  console.log(`  ${kosul ? "✓" : "✗"} ${metin}`);
}
async function bekle(kosul: () => Promise<boolean>, ad: string, ms = 15_000): Promise<void> {
  const son = Date.now() + ms;
  while (Date.now() < son) {
    if (await kosul().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Beklenen olmadı: ${ad}`);
}
const metinOf = (s: Sayfa, secici: string) => s.evaluate((x) => document.querySelector(x)?.textContent ?? "", secici);
const kutu = (s: Sayfa, secici: string) => s.evaluate((x) => document.querySelector<HTMLInputElement | HTMLSelectElement>(x)?.value ?? "", secici);
const varMi = (s: Sayfa, secici: string) => s.evaluate((x) => !!document.querySelector(x), secici);

/** Yatay taşma yok; görünür hedefler en az 44 px */
async function duzen(s: Sayfa, ad: string, alan: string, dokunmatik: boolean): Promise<void> {
  const d = await s.evaluate((a) => {
    const e = document.querySelector(a)!;
    return { sayfa: document.documentElement.scrollWidth - document.documentElement.clientWidth, alan: e.scrollWidth - e.clientWidth };
  }, alan);
  denetle(d.sayfa <= 0 && d.alan <= 0, `${ad}: yatay taşma yok (${d.sayfa}, ${d.alan})`);
  if (!dokunmatik) return;
  const kucuk: string[] = [];
  for (const o of await s.$$(["button", "a", "input:not([type=hidden])"].map((x) => `${alan} ${x}`).join(", "))) {
    if (!(await o.isVisible())) continue;
    const k = await o.boundingBox();
    if (k && k.width > 0 && (k.height < 43.5 || k.width < 43.5)) kucuk.push(`${await o.evaluate((e) => e.getAttribute("aria-label") ?? e.textContent?.trim().slice(0, 30) ?? e.tagName)} ${Math.round(k.width)}x${Math.round(k.height)}`);
  }
  denetle(!kucuk.length, `${ad}: hedefler en az 44 px${kucuk.length ? ` (küçük: ${kucuk.join(", ")})` : ""}`);
}
async function ekran(s: Sayfa, ad: string, tam = false): Promise<void> {
  if (EKRAN) await s.screenshot({ path: join(EKRAN, `${ad}.png`), fullPage: tam });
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
  const d = await import("../src/server/perakende/barkod-duzeltme");
  const depoYaz = await import("../src/server/perakende/ic-depo");
  const bolumYaz = await import("../src/server/perakende/depo-bolumu");
  const sql = postgres(DB_URL, { max: 2, onnotice: () => {} });

  type Kisi = { id: number; name: string; role: "admin" | "manager" | "staff"; branchId: string | null; sv: number };
  const kisi = async (name: string, role: Kisi["role"], branchId: string | null): Promise<Kisi> => {
    const [r] = await sql<{ id: number; session_version: number }[]>`INSERT INTO users (name, email, role, branch_id, password_hash) VALUES (${name}, ${`${randomUUID()}@ornek.test`}, ${role}, ${branchId}, 'x') RETURNING id, session_version`;
    return { id: r.id, name, role, branchId, sv: r.session_version };
  };
  const yonetici = await kisi("Asıl", "admin", null);
  const YANLIS = "8680000000044";
  /** Uydurma mağaza: iki bölümlü depo, doğru ve yanlış okutulan ürün, arşivdeki, metreyle satılan ve barkodsuz ürün */
  const magaza = async (dil: "tr" | "en") => {
    const id = `e2e-duzelt-${dil}-${randomBytes(3).toString("hex")}`;
    await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order, country, currency, business_type, sector, locale, features)
              VALUES (${id}, ${dil === "en" ? "Kilimani E2E" : "Deneme mağaza"}, 'fiziksel', 'asilpos', true, 60, ${dil === "en" ? "KE" : "TR"}, ${dil === "en" ? "KES" : "TRY"}, 'perakende', 'ev_yasam', ${dil}, ${sql.array(["barkod", "varyant", "stok", "malkabul", "sayim", "icdepo"])})`;
    await sql`INSERT INTO integration_state (key, value) VALUES (${`pos_kasa_stok:${id}`}, ${sql.json({ seviye: 3, at: new Date().toISOString() })})`;
    const depo = (await depoYaz.depoKaydet(yonetici, id, { ad: dil === "en" ? "Back store" : "Arka depo" })).id;
    const raf = (await bolumYaz.bolumKaydet(yonetici, id, depo, { ad: dil === "en" ? "Shelf A1" : "Raf A1" })).id;
    const urun = async (x: { ad: string; barkod: string | null; sku?: string; renk?: string; metre?: boolean }) =>
      (await k.urunOlustur(yonetici, id, { ad: x.ad, barkod: x.barkod, fiyat: 1_000_00, ...(x.sku ? { sku: x.sku } : {}), ...(x.metre ? { satisBirimi: "metre" as const } : {}), nitelikler: x.renk ? [{ name: dil === "en" ? "Colour" : "Renk", value: x.renk }] : [] })).urun.id;
    const [ad, renk] = dil === "en" ? ["Cotton Duvet Cover Double Size With Pillow Cases", "Grey"] : ["Pamuklu Çift Kişilik Nevresim Takımı Yastık Kılıflı", "Gri"];
    const dogru = await urun({ ad, renk, barkod: "8680000000013" });
    const arsiv = await urun({ ad: dil === "en" ? "Old Duvet Cover" : "Eski Nevresim", barkod: "8680000000020" });
    await k.urunArsivle(yonetici, id, arsiv, true);
    await urun({ ad: dil === "en" ? "Duvet Fabric" : "Nevresim Kumaşı", barkod: "8680000000037", metre: true });
    const kodlu = await urun({ ad: dil === "en" ? "Serving Tray" : "Servis Tepsisi", barkod: null, sku: "TRY-01" });
    const yanlisAd = dil === "en" ? "Embroidered Border Cotton Bath Towel Large Size" : "İşlemeli Kenarlı Büyük Boy Pamuklu Banyo Havlusu";
    const yanlis = await urun({ ad: yanlisAd, renk, barkod: YANLIS });
    return { id, dil, depo, raf, ad, renk, dogru, kodlu, yanlis, yanlisAd, mudur: await kisi(dil === "en" ? "Wanjiru" : "Ayşe", "manager", id), personel: await kisi(dil === "en" ? "Otieno" : "Mehmet", "staff", id), oteki: await kisi("Kamau", "staff", id) };
  };
  type Magaza = Awaited<ReturnType<typeof magaza>>;
  const KOLI = "KOLI-0001-2026-TEDARIKCI-77";
  const DOGRU = "8680000000013";
  const okut = (kim: Kisi, belge: number, kod: string, n: number, bolumId?: number | null, adet = 1) =>
    b.okutmalariYaz(kim, belge, { cihaz: `telefon-${kim.id}`, cihazAdi: null, gonderim: new Date().toISOString(), olaylar: Array.from({ length: n }, () => ({ id: randomUUID(), zaman: new Date().toISOString(), adet, barkod: kod, ...(bolumId === undefined ? {} : { bolumId }) })) });
  const malKabul = async (m: Magaza, no: string) => {
    const { id } = await b.belgeAc(m.personel, m.id, { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: no, tedarikciAdi: "Örnek", depo: m.depo });
    await okut(m.oteki, id, KOLI, 7, m.raf);
    await okut(m.oteki, id, DOGRU, 3, m.raf);
    return id;
  };
  /** Yanlış okutulan ürün tek okutmada 10 adet, doğru ürün 3 */
  const yanlisUrunlu = async (m: Magaza, no: string) => {
    const { id } = await b.belgeAc(m.personel, m.id, { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: no, tedarikciAdi: "Örnek", depo: m.depo });
    await okut(m.oteki, id, YANLIS, 1, m.raf, 10);
    await okut(m.oteki, id, DOGRU, 3, m.raf);
    return id;
  };
  /** Belgenin net adetleri: ürün ya da bilinmeyen kod → adet, ve bölümdeki toplam */
  const adetler = async (belge: number) => {
    const r = await sql<{ k: string; n: number }[]>`SELECT coalesce(urun_id::text, barkod) AS k, sum(adet)::int AS n FROM magaza_stok_okutmalari WHERE belge_id = ${belge} GROUP BY 1 HAVING sum(adet) <> 0`;
    return Object.fromEntries(r.map((x) => [x.k, x.n]));
  };
  const okutmaSayisi = async (belge: number) => (await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM magaza_stok_okutmalari WHERE belge_id = ${belge}`)[0].n;
  const gecmis = async (sube: string, action: string) => (await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM activity_log WHERE branch_id = ${sube} AND action = ${action}`)[0].n;

  const tarayici = await pw.chromium.launch();
  const oturumlu = async (kim: Kisi, w: number, dil: string) => {
    const telefon = w < 768;
    const baglam = await tarayici.newContext({ viewport: { width: w, height: telefon ? 720 : 900 }, deviceScaleFactor: 2, locale: dil === "en" ? "en-GB" : "tr-TR", ...(telefon ? { isMobile: true, hasTouch: true } : {}) });
    const guvenli = session.SESSION_COOKIE.startsWith("__Host-");
    await baglam.addCookies([{ name: session.SESSION_COOKIE, value: await session.signSession({ sub: String(kim.id), name: kim.name, role: kim.role, sv: kim.sv }), url: guvenli ? BASE.replace(/^http:/, "https:") : BASE, httpOnly: true, secure: guvenli, sameSite: "Lax" }]);
    const s = await baglam.newPage();
    s.on("pageerror", (e) => hatalar.push(`sayfa hatası (${kim.name}): ${e.message}`));
    await s.addInitScript(`var __name = (f) => f; window.__yerelKalsin = false; (${sahteKamera.toString()})();`);
    return { s, baglam };
  };
  /** Klavye gibi okuyucu */
  const okuyucu = async (s: Sayfa, kod: string) => {
    await s.keyboard.type(kod, { delay: 5 });
    await s.keyboard.press("Enter");
  };
  const DUGME = `[data-sayilanlar] [data-barkodu-duzelt="${KOLI}"]`;
  const ac = async (s: Sayfa, m: Magaza, belge: number, yol = "mal-kabul", dugme = DUGME) => {
    await s.goto(`${BASE}/panel/magaza/${yol}/${belge}`);
    await s.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
    await s.waitForSelector(dugme, { timeout: 30_000 });
  };
  const urunDugmesi = (m: Magaza, alan = "[data-sayilanlar]") => `${alan} [data-urunu-duzelt="${m.yanlis}"]`;

  const sunucu: ChildProcess = spawn(process.execPath, [join(root, "node_modules/next/dist/bin/next"), "start", "-p", String(PORT)], {
    cwd: root,
    env: { ...process.env, ...yalnizBuAdres(DB_URL), AUTH_SECRET, ADMIN_2FA_OPTIONAL: "1", NODE_ENV: "production", PORT: String(PORT) },
    stdio: ["ignore", "ignore", "pipe"],
  });
  sunucu.stderr?.on("data", (d: Buffer) => /error/i.test(d.toString()) && process.stderr.write(`  [sunucu] ${d.toString().slice(0, 400)}`));

  try {
    await bekle(async () => (await fetch(`${BASE}/giris`)).ok, "sunucu açılmadı", 60_000);
    const magazalar = { en: await magaza("en"), tr: await magaza("tr") };

    for (const dil of ["en", "tr"] as const) {
      if (!kosulur(1)) break;
      const m = magazalar[dil];
      const cumle = dil === "en" ? "7 units will move to this product: 10 instead of 3" : "7 adet bu ürüne geçer: 3 yerine 10";
      for (const w of [320, 390, 1280]) {
        console.log(`1. Mal kabul, ${dil}, ${w} px`);
        const belge = await malKabul(m, `INV-${w}`);
        const { s, baglam } = await oturumlu(m.personel, w, dil);
        await ac(s, m, belge);
        denetle(await varMi(s, "[data-fis-engelleri]"), "bilinmeyen barkod Tamamla'yı durduruyor");
        denetle((await metinOf(s, DUGME)) === (dil === "en" ? "Correct barcode" : "Barkodu düzelt"), "düğme satırda, şubenin dilinde");
        await duzen(s, `Liste ${dil} ${w}`, "[data-sayilanlar]", w < 768);
        await ekran(s, `liste-${dil}-${w}`, true);
        const once = await okutmaSayisi(belge);
        await s.click(DUGME);
        await s.waitForSelector("dialog[open] [data-barkod-duzelt]");
        await s.waitForFunction(() => document.activeElement?.id === "barkod-duzelt-kutu");
        denetle(true, "odak pencerenin okutma kutusunda");
        await okuyucu(s, DOGRU);
        await s.waitForSelector("[data-barkod-duzelt-sonuc]", { timeout: 15_000 });
        const onizleme = await metinOf(s, "[data-barkod-duzelt-onizleme]");
        denetle((await metinOf(s, "[data-barkod-duzelt-sonuc]")) === cumle, `önizleme: ${cumle}`);
        denetle(onizleme.includes(m.ad) && onizleme.includes(m.renk) && onizleme.includes(DOGRU), "ürünün adı, rengi ve barkodu yazıyor");
        denetle((await okutmaSayisi(belge)) === once && (await s.evaluate(() => document.querySelector("[data-kuyruk]")?.getAttribute("data-bekleyen"))) === "0", "pencerede okutulan barkod belgeye yazılmadı");
        await duzen(s, `Pencere ${dil} ${w}`, "dialog[open]", w < 768);
        await ekran(s, `pencere-${dil}-${w}`);
        await s.click("[data-barkod-duzelt-onay]");
        await s.waitForFunction(() => !document.querySelector("dialog[open]"));
        await s.waitForSelector("[data-barkod-duzeltmesi]");
        await s.waitForFunction((x) => !document.querySelector(x), DUGME);
        denetle(!(await varMi(s, "[data-fis-engelleri]")), "bilinmeyen satır ve Tamamla'nın engeli kalktı");
        denetle(JSON.stringify(await adetler(belge)) === JSON.stringify({ [m.dogru]: 10 }), "ürün 10 adet");
        const [bolum] = await sql<{ n: number }[]>`SELECT sum(adet)::int AS n FROM magaza_stok_okutmalari WHERE belge_id = ${belge} AND bolum_id = ${m.raf}`;
        denetle(bolum.n === 10 && (await metinOf(s, "[data-ilerleme-adet]")) === "10", "bölüm ve belgenin toplamı aynı");
        denetle((await metinOf(s, "[data-barkod-duzeltmesi]")).includes(KOLI), "ilk okutulan kod görünüyor");
        await duzen(s, `Düzeltmeler ${dil} ${w}`, "[data-barkod-duzeltmeleri]", w < 768);
        await ekran(s, `duzeltildi-${dil}-${w}`, true);
        await s.click("[data-barkod-duzeltmesi] button");
        await s.waitForSelector(DUGME);
        const geri = await adetler(belge);
        denetle(geri[KOLI] === 7 && geri[m.dogru] === 3 && !(await varMi(s, "[data-barkod-duzeltmesi]")), "geri alınca 7 bilinmeyen ve 3 ürün");
        denetle(await varMi(s, "[data-fis-engelleri]"), "Tamamla yeniden durdu");
        await baglam.close();
      }
    }

    const m = magazalar.en;
    if (kosulur(2)) {
      console.log("2. Arama: stok kodu, ad, arşivdeki, metreyle satılan, kamera (320 px)");
      const belge = await malKabul(m, "INV-2");
      const { s, baglam } = await oturumlu(m.personel, 320, "en");
      await ac(s, m, belge);
      await s.click(DUGME);
      await s.waitForSelector("dialog[open] [data-barkod-duzelt]");
      await s.fill("#barkod-duzelt-ad", "try-01");
      await s.keyboard.press("Enter");
      await s.waitForSelector(`[data-barkod-duzelt-onizleme="${m.kodlu}"]`);
      denetle((await metinOf(s, "[data-barkod-duzelt-onizleme]")).includes("TRY-01"), "stok koduyla bulunan ürün önizleniyor");
      await s.click("[data-barkod-duzelt-onizleme] button");
      await s.waitForSelector("#barkod-duzelt-ad");
      await s.fill("#barkod-duzelt-ad", "duvet");
      await s.keyboard.press("Enter");
      await s.waitForFunction(() => document.querySelectorAll("[data-barkod-duzelt-urun]").length === 3);
      const engelli = await s.evaluate(() => [...document.querySelectorAll<HTMLButtonElement>("[data-barkod-duzelt-urun]")].filter((x) => x.disabled).map((x) => x.textContent));
      denetle(engelli.length === 2 && /metre/.test(engelli[0] ?? "") && /Archived/.test(engelli[1] ?? ""), "metreyle satılan ve arşivdeki ürün nedeniyle görünüyor, seçilemiyor");
      await duzen(s, "Arama sonucu 320", "dialog[open]", true);
      await ekran(s, "arama-320");
      await okuyucu(s, "8680000000020");
      await s.waitForSelector("[data-barkod-duzelt-hata]");
      denetle(/Archived/.test(await metinOf(s, "[data-barkod-duzelt-hata]")) && !(await varMi(s, "[data-barkod-duzelt-onizleme]")), "arşivdeki ürün okutulunca nedeni yazıyor");
      await ekran(s, "arsiv-320");
      await s.click("dialog[open] [data-kamera-dugmesi]");
      await s.waitForSelector("[data-kamera-penceresi][data-durum='canli']", { timeout: 30_000 });
      await s.evaluate((kod) => void (window.__kamera!.kod = kod), DOGRU);
      await s.waitForFunction(() => !document.querySelector("[data-kamera-penceresi][open]"), undefined, { timeout: 30_000 });
      await s.waitForSelector(`[data-barkod-duzelt-onizleme="${m.dogru}"]`);
      denetle(await varMi(s, "dialog[open] [data-barkod-duzelt]"), "kamerayla okutulan ürün pencerede önizleniyor, pencere açık");
      denetle((await adetler(belge))[KOLI] === 7, "kameranın okuttuğu belgeye yazılmadı");
      await baglam.close();
    }

    if (kosulur(3)) {
      console.log("3. Bağlantı kesikken bekleyen okutma önce gider (390 px)");
      const belge = await malKabul(m, "INV-3");
      const { s, baglam } = await oturumlu(m.personel, 390, "en");
      await ac(s, m, belge);
      await baglam.setOffline(true);
      await okuyucu(s, KOLI);
      await s.waitForSelector("[data-kuyruk][data-bekleyen='1']");
      await s.click(DUGME);
      await s.waitForSelector("dialog[open] [data-barkod-duzelt]");
      await okuyucu(s, DOGRU);
      await s.waitForSelector("[data-barkod-duzelt-hata]");
      denetle(!(await varMi(s, "[data-barkod-duzelt-onizleme]")), "bağlantı yokken önizleme yok, nedeni yazıyor");
      await baglam.setOffline(false);
      await okuyucu(s, DOGRU);
      await s.waitForSelector("[data-barkod-duzelt-sonuc]");
      denetle((await metinOf(s, "[data-barkod-duzelt-sonuc]")).startsWith("8 units"), "telefonda bekleyen okutma önce gitti: 8 adet");
      await baglam.close();
    }

    if (kosulur(4)) {
      console.log("4. Yanıtı kaybolan düzeltme (390 px)");
      const belge = await malKabul(m, "INV-4");
      const { s, baglam } = await oturumlu(m.personel, 390, "en");
      await ac(s, m, belge);
      const once = await gecmis(m.id, "Okutulan barkod düzeltildi");
      await s.click(DUGME);
      await s.waitForSelector("dialog[open] [data-barkod-duzelt]");
      await okuyucu(s, DOGRU);
      await s.waitForSelector("[data-barkod-duzelt-sonuc]");
      await s.route(`**/panel/magaza/mal-kabul/${belge}`, (r) => void (r.request().method() === "POST" ? r.fetch().then(() => r.abort()) : r.continue()));
      await s.click("[data-barkod-duzelt-onay]");
      await s.waitForSelector("[data-barkod-duzelt-hata]");
      denetle(/No reply.*\(P-202\)/.test(await metinOf(s, "[data-barkod-duzelt-hata]")) && (await varMi(s, "[data-barkod-duzelt-hata] [data-kopyala]")) && (await adetler(belge))[m.dogru] === 10, "yazıldı ama yanıt gelmedi: pencere yeniden denemeyi söylüyor, uyarı kodu ve Kopyala var");
      await duzen(s, "Yanıtsız düzeltme en 390", "dialog[open]", true);
      await ekran(s, "yanitsiz-en-390");
      await s.unroute(`**/panel/magaza/mal-kabul/${belge}`);
      await s.click("[data-barkod-duzelt-onay]");
      await s.waitForSelector("[data-barkod-duzeltme-notu]");
      denetle((await adetler(belge))[m.dogru] === 10 && (await gecmis(m.id, "Okutulan barkod düzeltildi")) === once + 1, "yeniden denenince bir kez işlendi");
      await baglam.close();
    }

    if (kosulur(5)) {
      console.log("5. Son okutmalar (390 px)");
      const belge = (await b.belgeAc(m.personel, m.id, { tur: "transfer", depo: null, hedefDepo: m.depo })).id;
      const { s, baglam } = await oturumlu(m.personel, 390, "en");
      await s.goto(`${BASE}/panel/magaza/depo-transferi/${belge}`);
      await s.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
      await okuyucu(s, KOLI);
      await okuyucu(s, KOLI);
      await s.waitForFunction(() => document.querySelectorAll("[data-son-okutmalar] [data-durum='bilinmeyen']").length === 2);
      await s.click(`[data-son-okutmalar] [data-barkodu-duzelt="${KOLI}"]`);
      await s.waitForSelector("dialog[open] [data-barkod-duzelt]");
      await okuyucu(s, DOGRU);
      await s.waitForSelector("[data-barkod-duzelt-sonuc]");
      await s.click("[data-barkod-duzelt-onay]");
      await s.waitForSelector("[data-barkod-duzeltmesi]");
      await bekle(async () => (await metinOf(s, "[data-son-okutmalar] li")).includes(m.ad), "satır ürünün adını yazmadı");
      const satir = await metinOf(s, "[data-son-okutmalar] li");
      denetle(satir.includes(KOLI) && satir.includes("Barcode corrected") && !satir.includes("Unknown"), "Son okutmalar: ürünün adı, okutulan kod ve işareti");
      await duzen(s, "Son okutmalar 390", "[data-son-okutmalar]", true);
      await ekran(s, "son-okutmalar-390", true);
      await s.evaluate(() => [...document.querySelectorAll<HTMLButtonElement>("[data-son-okutmalar] li:first-child button")].find((x) => x.textContent?.trim() === "Undo")!.click());
      await bekle(async () => (await adetler(belge))[m.dogru] === 1, "geri alma ürüne işlemedi");
      await bekle(async () => (await metinOf(s, `[data-sayilan="u${m.dogru}"]`)).endsWith("1"), "ürünün toplamı azalmadı");
      denetle(!(await varMi(s, `[data-sayilan="b${KOLI}"]`)), "düzeltilmiş okutmanın geri alması ürününden düştü, bilinmeyen satır açmadı");
      await okuyucu(s, KOLI);
      await s.waitForSelector(DUGME);
      await bekle(async () => (await adetler(belge))[KOLI] === 1, "aynı kod yazılmadı");
      denetle((await adetler(belge))[m.dogru] === 1, "aynı kodun yeni okutması yeniden bilinmeyen satır, ürüne yazılmadı");
      await baglam.close();
    }

    if (kosulur(6)) {
      console.log("6. Okutmaya kapalı belge ve incelemedeki sayım (müdür, 390 px)");
      const belge = await malKabul(m, "INV-6");
      await d.barkoduDuzelt(m.personel, belge, { id: randomUUID(), kod: KOLI, urunId: m.dogru, okutma: 7, adet: 7 });
      await b.belgeyiIptalEt(m.mudur, belge, "Yanlış açıldı");
      const { s, baglam } = await oturumlu(m.mudur, 390, "en");
      await s.goto(`${BASE}/panel/magaza/mal-kabul/${belge}`);
      await s.waitForSelector("[data-fis-belgesi]", { timeout: 30_000 });
      denetle(!(await varMi(s, "[data-barkodu-duzelt]")), "iptal edilmiş mal kabulde düğme yok");
      denetle((await metinOf(s, "[data-barkod-duzeltmesi]")).includes(KOLI) && !(await varMi(s, "[data-barkod-duzeltmesi] button")), "kapanmış belgede ilk okutulan kod görünüyor, geri alma yok");
      const sayim = (await b.belgeAc(m.personel, m.id, { tur: "sayim", kapsam: "tam" })).id;
      await okut(m.personel, sayim, KOLI, 2);
      await okut(m.personel, sayim, DOGRU, 1);
      await ac(s, m, sayim, "sayim");
      denetle(true, "sayılırken düğme sayım ekranında da var");
      const { surum } = await b.sayimiBitir(m.personel, sayim);
      await b.kasaSonucuYaz(m.id, { belge: sayim, surum, kasa: KASA, egitim: false, satirlar: [[m.dogru, 0, 1, 0]], sayilmayanlar: [], kasadaYok: [], disarida: 0 });
      await s.goto(`${BASE}/panel/magaza/sayim/${sayim}?suzgec=bilinmeyen`);
      await s.waitForSelector("[data-barkod-duzelt-notu]", { timeout: 30_000 });
      const not = await metinOf(s, "[data-barkod-duzelt-notu]");
      denetle(not.includes(await metinOf(s, "[data-eylem='devam']")) && !(await varMi(s, "[data-barkodu-duzelt]")), `incelemede düğme yok, yapılacak yazıyor: ${not}`);
      await duzen(s, "İnceleme 390", "[data-barkod-duzelt-notu]", true);
      await ekran(s, "inceleme-390", true);
      await s.goto(`${BASE}/panel/magaza/sayim/${sayim}`);
      await s.waitForSelector("[data-barkod-duzelt-notu='urun']", { timeout: 30_000 });
      denetle((await metinOf(s, "[data-barkod-duzelt-notu='urun']")).includes(await metinOf(s, "[data-eylem='devam']")) && !(await varMi(s, "[data-urunu-duzelt]")), "yanlış okutulan ürün için de önce sayımın açılması gerektiği yazıyor");
      await ekran(s, "inceleme-urun-390", true);
      await baglam.close();
    }

    if (kosulur(7)) {
      console.log("7. Kamera sayfayı yenileyince pencere geri gelir (listeden girilmiş belge, 390 px)");
      const belge = await malKabul(m, "INV-7");
      const { s, baglam } = await oturumlu(m.personel, 390, "en");
      const yol = `/panel/magaza/mal-kabul/${belge}`;
      await s.goto(`${BASE}/panel/magaza/mal-kabul`);
      await s.click(`a[href="${yol}"]`);
      await s.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
      await s.click(DUGME);
      await s.waitForSelector("dialog[open] [data-barkod-duzelt]");
      await s.click("dialog[open] [data-kamera-dugmesi]");
      await s.waitForSelector("[data-kamera-penceresi][data-durum='dokunus']", { timeout: 30_000 });
      denetle(await varMi(s, `dialog[open] [data-barkod-duzelt="${KOLI}"]`), "sayfa yenilendi, pencere aynı kodla geri geldi");
      await s.click("[data-kamera-baslat]");
      await s.waitForSelector("[data-kamera-penceresi][data-durum='canli']", { timeout: 30_000 });
      await s.evaluate((kod) => void (window.__kamera!.kod = kod), DOGRU);
      await s.waitForSelector(`[data-barkod-duzelt-onizleme="${m.dogru}"]`, { timeout: 30_000 });
      await bekle(async () => (await s.evaluate(() => document.querySelector("[data-kuyruk]")?.getAttribute("data-bekleyen"))) === "0", "kuyruk boşalmadı");
      denetle(JSON.stringify(await adetler(belge)) === JSON.stringify({ [m.dogru]: 3, [KOLI]: 7 }), "okutulan ürün belgeye yazılmadı");
      denetle(await s.evaluate(() => sessionStorage.getItem("laf:barkod-kamera:ac") === null), "yenileme işareti kullanıldı");
      await s.click("[data-barkod-duzelt-onay]");
      await s.waitForSelector("[data-barkod-duzeltmesi]");
      await s.route(`**${yol}`, (r) => void (r.request().method() === "POST" ? r.fetch().then(() => r.abort()) : r.continue()));
      await s.click("[data-barkod-duzeltmesi] button");
      await s.waitForSelector(DUGME);
      await bekle(async () => (await metinOf(s, "[data-barkod-duzeltme-notu]")).includes("undone"), "geri alındığı yazmadı");
      denetle((await adetler(belge))[KOLI] === 7 && !(await varMi(s, "[data-barkod-duzeltme-hatasi]")), "geri almanın yanıtı kayboldu: ekran geri alındığını yazıyor, yeniden denetmiyor");
      await baglam.close();
    }

    for (const dil of ["en", "tr"] as const) {
      if (!kosulur(8)) break;
      const m = magazalar[dil];
      const cumle = dil === "en" ? "4 units will move: this product goes from 10 to 6, the other from 3 to 7" : "4 adet geçer: bu üründe 10 yerine 6, öbüründe 3 yerine 7";
      for (const w of [320, 390, 1280]) {
        console.log(`8. Yanlış okutulan ürün, ${dil}, ${w} px`);
        const belge = await yanlisUrunlu(m, `INV-8-${w}`);
        const { s, baglam } = await oturumlu(m.personel, w, dil);
        await ac(s, m, belge, "mal-kabul", urunDugmesi(m));
        denetle((await metinOf(s, urunDugmesi(m))) === (dil === "en" ? "Correct product" : "Ürünü düzelt"), "düğme ürünün satırında, şubenin dilinde");
        await duzen(s, `Ürün listesi ${dil} ${w}`, "[data-sayilanlar]", w < 768);
        const adPayi = await s.evaluate((x) => {
          const li = document.querySelector(x)!;
          return li.querySelector(".truncate")!.getBoundingClientRect().width / li.getBoundingClientRect().width;
        }, `[data-sayilan="u${m.yanlis}"]`);
        denetle(adPayi > 0.6, `düğme ürünün adını kısaltmıyor (satırın %${Math.round(adPayi * 100)}'i)`);
        await ekran(s, `urun-liste-${dil}-${w}`, true);
        await s.click(urunDugmesi(m));
        await s.waitForSelector("dialog[open] #barkod-duzelt-adet");
        denetle((await kutu(s, "#barkod-duzelt-adet")) === "10", "adet kutusunda hepsi yazıyor");
        await s.fill("#barkod-duzelt-adet", "4");
        await okuyucu(s, DOGRU);
        await s.waitForSelector("[data-barkod-duzelt-sonuc]", { timeout: 15_000 });
        denetle((await kutu(s, "#barkod-duzelt-adet")) === "4", "adet kutusu odaktayken okutulan barkod kutuya yazılmadı");
        denetle((await metinOf(s, "[data-barkod-duzelt-sonuc]")) === cumle, `önizleme: ${cumle}`);
        const onizleme = await metinOf(s, "[data-barkod-duzelt-onizleme]");
        denetle(onizleme.includes(m.yanlisAd) && onizleme.includes(m.ad), "önizleme iki ürünün de adını yazıyor");
        const gorunur = await s.evaluate(() => {
          const [c, o] = ["[data-barkod-duzelt-sonuc]", "[data-barkod-duzelt-onay]"].map((x) => document.querySelector(x)!.getBoundingClientRect());
          return c.top >= 0 && c.bottom <= o.top;
        });
        denetle(gorunur, "sonuç cümlesi kaydırmadan, onay düğmesinin üstünde görünüyor");
        denetle(!(await varMi(s, "#barkod-duzelt-bolum")), "tek bölümde bölüm sorulmuyor");
        await duzen(s, `Ürün penceresi ${dil} ${w}`, "dialog[open]", w < 768);
        await ekran(s, `urun-pencere-${dil}-${w}`);
        await s.click("[data-barkod-duzelt-onay]");
        await s.waitForFunction(() => !document.querySelector("dialog[open]"));
        await s.waitForSelector("[data-barkod-duzeltmesi]");
        const sonra = await adetler(belge);
        denetle(sonra[m.yanlis] === 6 && sonra[m.dogru] === 7, "yanlış üründe 6, doğru üründe 7");
        await bekle(async () => (await metinOf(s, `[data-sayilan="u${m.yanlis}"]`)).includes("6") && (await metinOf(s, `[data-sayilan="u${m.dogru}"]`)).includes("7"), "liste yenilenmedi");
        const [bolum] = await sql<{ n: number }[]>`SELECT sum(adet)::int AS n FROM magaza_stok_okutmalari WHERE belge_id = ${belge} AND bolum_id = ${m.raf}`;
        denetle(bolum.n === 13 && (await metinOf(s, "[data-ilerleme-adet]")) === "13", "bölüm ve belgenin toplamı aynı");
        denetle((await metinOf(s, "[data-barkod-duzeltmesi]")).includes(m.yanlisAd), "düzeltmede okutulan ürünün adı görünüyor");
        await duzen(s, `Ürün düzeltmesi ${dil} ${w}`, "[data-barkod-duzeltmeleri]", w < 768);
        await ekran(s, `urun-duzeltildi-${dil}-${w}`, true);
        await s.click("[data-barkod-duzeltmesi] button");
        await s.waitForFunction(() => !document.querySelector("[data-barkod-duzeltmesi]"));
        await bekle(async () => (await metinOf(s, "[data-barkod-duzeltme-notu]")).includes(m.yanlisAd), "geri alma notu yazılmadı");
        const geri = await adetler(belge);
        denetle(geri[m.yanlis] === 10 && geri[m.dogru] === 3, "geri alınca 10 ve 3");
        await baglam.close();
      }
    }

    if (kosulur(8)) {
      console.log("8. Ürün aranırken adet değişir (390 px)");
      const belge = await yanlisUrunlu(m, "INV-8-yolda");
      const { s, baglam } = await oturumlu(m.personel, 390, "en");
      await ac(s, m, belge, "mal-kabul", urunDugmesi(m));
      const yol = `**/panel/magaza/mal-kabul/${belge}`;
      for (const [ilk, degistir, gecen] of [["4", () => s.click("[data-barkod-duzelt-hepsi]"), 10], ["10", () => s.fill("#barkod-duzelt-adet", "4"), 4]] as const) {
        await s.click(urunDugmesi(m));
        await s.waitForSelector("dialog[open] #barkod-duzelt-adet");
        await s.fill("#barkod-duzelt-adet", ilk);
        let bekleyen = 0;
        await s.route(yol, (r) => void (bekleyen++, setTimeout(() => void r.continue(), 1_200)));
        await okuyucu(s, DOGRU);
        await bekle(async () => bekleyen > 0, "arama gönderilmedi");
        await degistir();
        await s.waitForSelector("[data-barkod-duzelt-sonuc]", { timeout: 15_000 });
        await s.unroute(yol);
        denetle((await metinOf(s, "[data-barkod-duzelt-sonuc]")).startsWith(`${gecen} units will move`), `arama yoldayken ${ilk} yerine ${gecen} yazıldı: önizleme ${gecen} adet`);
        if (gecen === 10) await s.keyboard.press("Escape");
        else await s.click("[data-barkod-duzelt-onay]");
        await s.waitForFunction(() => !document.querySelector("dialog[open]"));
      }
      const son = await adetler(belge);
      denetle(son[m.yanlis] === 6 && son[m.dogru] === 7, `kutudaki 4 adet geçti (${son[m.yanlis]} ve ${son[m.dogru]})`);
      await baglam.close();
    }

    if (kosulur(9)) {
      console.log("9. Yanlış ürün: bölümler, Son okutmalar, kamera (390 px)");
      const belge = (await b.belgeAc(m.personel, m.id, { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "INV-9", tedarikciAdi: "Örnek", depo: m.depo })).id;
      await okut(m.oteki, belge, YANLIS, 1, m.raf, 6);
      await okut(m.oteki, belge, YANLIS, 1, null, 4);
      const { s, baglam } = await oturumlu(m.personel, 390, "en");
      const yol = `/panel/magaza/mal-kabul/${belge}`;
      await s.goto(`${BASE}/panel/magaza/mal-kabul`);
      await s.click(`a[href="${yol}"]`);
      await s.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
      await s.click(urunDugmesi(m));
      await s.waitForSelector("dialog[open] #barkod-duzelt-adet");
      denetle(!(await varMi(s, "#barkod-duzelt-bolum")), "hepsi geçecekken bölüm sorulmuyor");
      await s.fill("#barkod-duzelt-adet", "3");
      await s.waitForSelector("#barkod-duzelt-bolum");
      const secenekler = await s.evaluate(() => [...document.querySelectorAll("#barkod-duzelt-bolum option")].map((x) => x.textContent));
      denetle(secenekler.length === 3 && secenekler.some((x) => x?.includes("Shelf A1") && x.includes("6")) && secenekler.some((x) => x?.includes("No section") && x.includes("4")), `bir kısmı geçecekken bölüm soruluyor: ${secenekler.join(" | ")}`);
      await okuyucu(s, DOGRU);
      await s.waitForSelector("[data-barkod-duzelt-hata]");
      denetle(!(await varMi(s, "[data-barkod-duzelt-sonuc]")), "bölüm seçilmeden önizleme yok, nedeni yazıyor");
      await duzen(s, "Bölüm seçimi 390", "dialog[open]", true);
      await ekran(s, "urun-bolum-390");
      await s.selectOption("#barkod-duzelt-bolum", "null");
      await s.waitForSelector("[data-barkod-duzelt-sonuc]");
      denetle((await metinOf(s, "[data-barkod-duzelt-sonuc]")) === "3 units will move: this product goes from 10 to 7, the other from 0 to 3", "bölüm seçilince seçilmiş ürün kendiliğinden önizlendi");
      await s.fill("#barkod-duzelt-adet", "5");
      await s.waitForSelector("[data-barkod-duzelt-hata]");
      denetle(/section/.test(await metinOf(s, "[data-barkod-duzelt-hata]")) && !(await varMi(s, "[data-barkod-duzelt-sonuc]")), "bölümde o kadar yoksa nedeni yazıyor");
      await s.fill("#barkod-duzelt-adet", "3");
      await s.waitForSelector("[data-barkod-duzelt-sonuc]");
      await s.click("dialog[open] [data-kamera-dugmesi]");
      await s.waitForSelector("[data-kamera-penceresi][data-durum='dokunus']", { timeout: 30_000 });
      await s.waitForSelector("dialog[open] #barkod-duzelt-bolum", { timeout: 30_000 });
      denetle((await kutu(s, "#barkod-duzelt-adet")) === "3" && (await kutu(s, "#barkod-duzelt-bolum")) === "null", "sayfa yenilendi, pencere aynı ürün, adet ve bölümle geri geldi");
      await s.click("[data-kamera-baslat]");
      await s.waitForSelector("[data-kamera-penceresi][data-durum='canli']", { timeout: 30_000 });
      await s.evaluate((kod) => void (window.__kamera!.kod = kod), DOGRU);
      await s.waitForSelector(`[data-barkod-duzelt-onizleme="${m.dogru}"]`, { timeout: 30_000 });
      await s.click("[data-barkod-duzelt-onay]");
      await s.waitForSelector("[data-barkod-duzeltmesi]");
      const bolumde = await sql<{ urun_id: number; bolum_id: number | null; n: number }[]>`SELECT urun_id, bolum_id, sum(adet)::int AS n FROM magaza_stok_okutmalari WHERE belge_id = ${belge} GROUP BY 1, 2 HAVING sum(adet) <> 0`;
      const n = (u: number, x: number | null) => bolumde.find((r) => r.urun_id === u && r.bolum_id === x)?.n;
      denetle(bolumde.length === 3 && n(m.yanlis, m.raf) === 6 && n(m.yanlis, null) === 1 && n(m.dogru, null) === 3, "3 adet yalnız seçilen bölümden geçti, bölümü aynı kaldı");
      await okuyucu(s, YANLIS);
      await s.waitForSelector(urunDugmesi(m, "[data-son-okutmalar] li:first-child"));
      await duzen(s, "Son okutmalar, ürün 390", "[data-son-okutmalar]", true);
      await ekran(s, "urun-son-okutmalar-390", true);
      await s.click(urunDugmesi(m, "[data-son-okutmalar] li:first-child"));
      await s.waitForSelector("dialog[open] #barkod-duzelt-adet");
      denetle((await kutu(s, "#barkod-duzelt-adet")) === "1", "Son okutmalar'dan açılınca o okutmanın adedi hazır");
      await baglam.close();
    }
  } finally {
    await tarayici.close();
    sunucu.kill("SIGTERM");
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
