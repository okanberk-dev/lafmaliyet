/**
 * Önceki sayımları toplamanın gerçek tarayıcı denemesi (docs/MAGAZA-STOK.md §16 › Önceki sayımları toplama). Kasa zamanlı benzetimle
 * öykünülür (tests/helpers/zamanli-kasa.ts); eski sayımlar veri katmanıyla, geçmiş saatlerle açılıp kasada uygulanır.
 *
 * 1. İngilizce mağaza (İç depolar açık), yetkili (1280 px): iki uygulanmış, bir onay bekleyen tam sayım. Listedeki "Add up counts" ile
 *    açılır; numaralar hazır gelir, bölüm yazılmaz, sayımdaki listeden seçilir. Aynı bölüm iki sayıma seçilince "aynı yer iki kez
 *    sayıldı" yazar. Havlunun iki bölümü ve toplamı yazar. Önizleme hiçbir şey yazmaz.
 * 2. Onay bekleyen sayım düğmeyi kapatır; bağlantısıyla gidilir, "Keep" ile onaylanır, kasa uygulayınca işaretli gelir.
 * 3. Tek basışla toplanır (iki kez basılsa da tek belge); kasanın yanıtıyla onay kendiliğinden geçer, kasa uygular. Eski belgeler,
 *    satırları ve okutmaları bayt bayt aynıdır. Aynı sayımlar ikinci kez yazılmaz. Bölümün adı sonra değişir;
 *    açık duran ekranda da o bölümdür, numarası ikinci bir bölüm açmaz.
 * 4. Depo ayrı toplanır, Mağaza'nın stoğu değişmez.
 * 5. Türkçe mağaza (koyu, 320 px): aynı yer iki kez sayılmış; soru yanıtlanmadan düğme açılmaz. Toplayanın yetkisi arada alınınca
 *    belge nedenini yazar, başka yetkili "Onayla" der. Personel ekrana giremez.
 * 6. Sayım sürerken depoya transfer olan mağaza: onaydan önce belge sorulur, yanıtlanmadan onaylanmaz, "sayılmadı" denince stok sayılan kalır.
 *    Sayım bittikten sonra tamamlanan ikinci transferi kasa uygulayana kadar Onayla kapalıdır; Sıfırla ondan çıkan malı bir kez düşer.
 *    Uygulanmış sayımda kalan barkodun ürünü eklenir: listede işaretlenir, toplamaya adedi girer, transfer ikinci kez eklenmez. Mal kabul
 *    listesi bilinmeyen barkodu ve adedi detayıyla aynı yazar.
 * İptal edilen toplamanın bölümleri geri gelir. Liste açıkken okutulan kod hiçbir şey seçmez. Sunucu canlıdaki gibi UTC'de çalışır, sayımların saati
 * mağazanınkidir.
 * Her ekranda yatay taşma yok, düğmeler en az 44 px; İngilizce mağazada Türkçe harf yok.
 *
 *   E2E_DATABASE_URL=postgres://localhost/lm_topla_e2e npx tsx scripts/magaza-sayim-topla-e2e.ts
 *
 * Seçenekler (ortam): E2E_PORT (3937), E2E_EKRAN (ekran görüntülerinin klasörü; verilmezse alınmaz), E2E_GELISTIRME=1 (derleme yerine
 * `next dev`), Playwright projede yoksa NODE_PATH'ten alınır.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import postgres from "postgres";

import { isLocalDbUrl } from "./test-db";
import { yalnizBuAdres } from "../src/server/db/adres";

const root = process.cwd();
const yukle = createRequire(join(root, "package.json"));
const DB_URL = process.env.E2E_DATABASE_URL?.trim() ?? "";
const PORT = Number(process.env.E2E_PORT ?? 3937);
const BASE = `http://localhost:${PORT}`;
const EKRAN = process.env.E2E_EKRAN?.trim() || null;
const GELISTIRME = process.env.E2E_GELISTIRME === "1";
/** Geliştirmede sayfa ilk açılışta derlenir */
const SURE = GELISTIRME ? 180_000 : 20_000;
const SUBE = "e2e-topla";
const SUBE_TR = "e2e-topla-tr";
const SUBE_SON = "e2e-topla-son";
const EPOSTALAR = ["e2e-topla-mudur@ornek.test", "e2e-topla-tr1@ornek.test", "e2e-topla-tr2@ornek.test", "e2e-topla-p@ornek.test", "e2e-topla-son@ornek.test"];
const SAYIM = "/panel/magaza/sayim";
const TOPLA = `${SAYIM}/topla`;
const BOLUMLER = "/panel/magaza/bolumler";

interface Oge {
  boundingBox(): Promise<{ width: number; height: number } | null>;
  isVisible(): Promise<boolean>;
  evaluate<T>(f: (e: Element) => T): Promise<T>;
}
interface Sayfa {
  goto(url: string, o?: Record<string, unknown>): Promise<unknown>;
  url(): string;
  evaluate<T, A = undefined>(f: (a: A) => T | Promise<T>, a?: A): Promise<T>;
  waitForURL(re: RegExp, o?: Record<string, unknown>): Promise<void>;
  waitForSelector(s: string, o?: Record<string, unknown>): Promise<unknown>;
  click(s: string, o?: Record<string, unknown>): Promise<void>;
  isChecked(s: string): Promise<boolean>;
  keyboard: { type(t: string, o?: { delay?: number }): Promise<void>; press(k: string): Promise<void> };
  setViewportSize(o: { width: number; height: number }): Promise<void>;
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
const kodOf = (i: number) => ean13(`628${String(800 + i).padStart(9, "0")}`);
const EN_URUNLER = ["Bath Towel Grey", "Glass Jar", "Table Runner Linen", "Candle Amber", "Cushion Cover Sand"];
const TR_URUNLER = Array.from({ length: 14 }, (_, i) => `Nevresim takımı çift kişilik ${["bej", "gri", "mavi", "yeşil", "pudra", "beyaz", "lacivert"][i % 7]} ${i < 7 ? "saten" : "ranforce"}`);

async function bekle(kosul: () => Promise<boolean>, ms: number, ad: string): Promise<void> {
  const son = Date.now() + ms;
  while (Date.now() < son) {
    if (await kosul().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Beklenen olmadı: ${ad}`);
}

async function hazirla(sql: postgres.Sql) {
  for (const sube of [SUBE, SUBE_TR, SUBE_SON]) {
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
    await sql`DELETE FROM magaza_depolari WHERE branch_id = ${sube}`;
  }
  await sql`DELETE FROM users WHERE email IN ${sql(EPOSTALAR)}`;
  const kisi = async (name: string, email: string, role: Kisi["role"], branchId: string): Promise<Kisi> => {
    const [r] = await sql<{ id: number; session_version: number }[]>`INSERT INTO users (name, email, role, branch_id, password_hash) VALUES (${name}, ${email}, ${role}, ${branchId}, 'x') RETURNING id, session_version`;
    return { id: r.id, name, role, branchId, sv: r.session_version };
  };
  for (const [id, ad, ulke, para, dil, sira, ozellikler] of [
    [SUBE, "Karen counts E2E", "KE", "KES", "en", 61, ["barkod", "varyant", "stok", "malkabul", "sayim", "icdepo"]],
    [SUBE_SON, "Lavington counts E2E", "KE", "KES", "en", 63, ["barkod", "varyant", "stok", "malkabul", "sayim", "icdepo"]],
    [SUBE_TR, "Sayım toplama E2E", "TR", "TRY", "tr", 62, ["barkod", "varyant", "stok", "malkabul", "sayim"]],
  ] as const) {
    await sql`DELETE FROM branches WHERE id = ${id}`;
    await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order, country, currency, business_type, sector, locale, features)
              VALUES (${id}, ${ad}, 'fiziksel', 'asilpos', true, ${sira}, ${ulke}, ${para}, 'perakende', 'ev_yasam', ${dil}, ${sql.array([...ozellikler])})`;
    await sql`INSERT INTO integration_state (key, value) VALUES (${`pos_kasa_stok:${id}`}, ${sql.json({ seviye: 4, at: new Date().toISOString() })}) ON CONFLICT (key) DO UPDATE SET value = excluded.value`;
  }
  const urunler = async (sube: string, adlar: readonly string[]) => {
    const l: number[] = [];
    for (const [i, ad] of adlar.entries()) l.push((await sql<{ id: number }[]>`INSERT INTO perakende_urunler (branch_id, ad, barkod, kategori_yolu, satis_birimi, fiyat) VALUES (${sube}, ${ad}, ${kodOf(i)}, 'Bedroom', 'adet', ${100_000 + i}) RETURNING id`)[0].id);
    return l;
  };
  return {
    mudur: await kisi("Wanjiru", EPOSTALAR[0], "manager", SUBE),
    tr1: await kisi("Deniz", EPOSTALAR[1], "manager", SUBE_TR),
    tr2: await kisi("Selin", EPOSTALAR[2], "manager", SUBE_TR),
    p: await kisi("Otieno", EPOSTALAR[3], "staff", SUBE),
    son: await kisi("Achieng", EPOSTALAR[4], "manager", SUBE_SON),
    urunSon: await urunler(SUBE_SON, EN_URUNLER),
    depoSon: (await sql<{ id: number }[]>`INSERT INTO magaza_depolari (branch_id, ad) VALUES (${SUBE_SON}, 'Back room') RETURNING id`)[0].id,
    urun: await urunler(SUBE, EN_URUNLER),
    urunTr: await urunler(SUBE_TR, TR_URUNLER),
    depo: (await sql<{ id: number }[]>`INSERT INTO magaza_depolari (branch_id, ad) VALUES (${SUBE}, 'Back room') RETURNING id`)[0].id,
  };
}

const telefon = (width: number, o: Record<string, unknown> = {}) => ({ viewport: { width, height: 760 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: "en-GB", ...o });
const BILGISAYAR = { viewport: { width: 1280, height: 900 }, locale: "en-GB" };

const metinOf = (s: Sayfa, q: string) => s.evaluate((x) => document.querySelector(x)?.textContent ?? "", q);
const varMi = (s: Sayfa, q: string) => s.evaluate((x) => !!document.querySelector(x), q);
const ozellikOf = (s: Sayfa, q: string, ad: string) => s.evaluate(([x, a]) => document.querySelector(x)?.getAttribute(a) ?? null, [q, ad] as const);
const kapali = (s: Sayfa, q: string) => s.evaluate((x) => (document.querySelector(x) as HTMLButtonElement | null)?.disabled ?? true, q);
/** Sayımın seçili bölümü, düğmesinde yazan */
const bolumu = async (s: Sayfa, id: number) => (await ozellikOf(s, `[data-bolum-yeri='${id}'] [data-bolum-secici]`, "aria-label"))?.replace(/^[^:]*: /, "") ?? null;
const bolumListesiniAc = async (s: Sayfa, id: number) => {
  await s.click(`[data-bolum-yeri='${id}'] [data-bolum-secici]`);
  await s.waitForSelector("dialog[open] [data-bolum-listesi]", { timeout: SURE });
};
/** Açık listenin düğmeleri: ad, altındaki sayım ve seçiciyle */
const listede = (s: Sayfa) =>
  s.evaluate(() =>
    [...document.querySelectorAll("dialog[open] [data-bolum-secenegi], dialog[open] [data-yeni-bolum]")].map((e) => {
      const [ad, ...not] = [...e.querySelectorAll("span")].length ? [e.querySelector("span")!.firstChild!.textContent!, ...[...e.querySelectorAll("span span")].map((x) => x.textContent!)] : [e.textContent!];
      const id = e.getAttribute("data-bolum-secenegi");
      return { ad, not: not.join(), secici: id === null ? `[data-yeni-bolum='${e.getAttribute("data-yeni-bolum")}']` : `[data-bolum-secenegi='${id}']` };
    }),
  );
const listeYazisi = async (s: Sayfa) => (await listede(s)).map((x) => (x.not ? `${x.ad} (${x.not})` : x.ad)).join(" | ");
const bolumSec = async (s: Sayfa, id: number, ad: string) => {
  await bolumListesiniAc(s, id);
  const x = (await listede(s)).find((y) => y.ad === ad || y.secici === `[data-yeni-bolum='${ad}']`);
  if (!x) throw new Error(`listede "${ad}" yok: ${await listeYazisi(s)}`);
  await s.click(`dialog[open] ${x.secici}`);
  await bekle(async () => !(await varMi(s, "dialog[open]")), SURE, "liste kapanmadı");
};
const ayniYerYazisi = (s: Sayfa) => s.evaluate(() => [...document.querySelectorAll("[data-ayni-yer]")].map((x) => x.textContent));
async function duzen(s: Sayfa, ad: string, alan: string, turkce = false): Promise<void> {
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
  const { bolumKaydet } = await import("../src/server/perakende/depo-bolumu");
  const db = (await import("../src/server/db")).getDb();
  const { bakilmisOnay } = await import("../tests/helpers/bakilmis-onay");
  const { ZamanliKasa: Kasa } = await import("../tests/helpers/zamanli-kasa");
  const kasaModulleri = { belge: b, kasa: await import("../src/server/perakende/stok-kasa"), cikti: await import("../src/server/perakende/stok-kasa-cikti") };
  const sql = postgres(DB_URL, { max: 2, onnotice: () => {} });
  let sunucu: ChildProcess | null = null;
  const tarayici = await pw.chromium.launch().catch(() => pw!.chromium.launch({ channel: "chrome" }));

  const oturumlu = async (k: Kisi, o: Record<string, unknown>): Promise<{ s: Sayfa; baglam: Baglam }> => {
    const baglam = await tarayici.newContext(o);
    const guvenli = session.SESSION_COOKIE.startsWith("__Host-");
    await baglam.addCookies([{ name: session.SESSION_COOKIE, value: await session.signSession({ sub: String(k.id), name: k.name, role: k.role, sv: k.sv }), url: guvenli ? BASE.replace(/^http:/, "https:") : BASE, httpOnly: true, secure: guvenli, sameSite: "Lax" }]);
    const s = await baglam.newPage();
    if (GELISTIRME) s.setDefaultTimeout(SURE);
    await s.addInitScript("var __name = (f) => f;");
    s.on("pageerror", (e) => hatalar.push(`sayfa hatası (${k.name}): ${e.message}`));
    s.on("console", (x) => {
      if (/hydrat/i.test(x.text()) && !/caret-color/.test(x.text())) hatalar.push(`sunucu ve tarayıcı ayrıştı, ${s.url()}: ${x.text().slice(0, 4000)}`);
    });
    return { s, baglam };
  };
  const ekran = async (s: Sayfa, ad: string, tam = true) => {
    if (!EKRAN) return;
    await s.evaluate(() => document.querySelectorAll<HTMLElement>("nextjs-portal").forEach((x) => (x.style.display = "none")));
    await s.screenshot({ path: join(EKRAN, `${ad}.png`), fullPage: tam });
  };
  const git = (s: Sayfa, yol: string) => s.goto(`${BASE}${yol}`, { waitUntil: GELISTIRME ? "load" : "networkidle", timeout: SURE });
  const ac = async (s: Sayfa, yol: string) => {
    await git(s, yol);
    await s.waitForSelector("[data-sayim-topla]", { timeout: SURE });
  };
  /** Sayım listesi satırlarıyla gelince: sayfa akıtılır, "yok" denetimi boş iskelete bakmasın */
  const listeyiAc = async (s: Sayfa) => {
    await git(s, SAYIM);
    await s.waitForSelector("[data-sayim-listesi]", { timeout: SURE });
  };
  /** Önizleme ekrandaki seçimin olunca */
  const guncel = (s: Sayfa) => s.waitForSelector("[data-sayim-topla][data-guncel]", { timeout: SURE });
  const belgeOf = async (id: number) => (await sql<{ durum: string; onaylayan_id: number | null }[]>`SELECT durum, onaylayan_id FROM magaza_stok_belgeleri WHERE id = ${id}`)[0];
  const belgeNo = (s: Sayfa) => Number(/\/(\d+)(\?|$)/.exec(s.url())![1]);
  const satirRakamlari = (s: Sayfa, urun: string) =>
    s.evaluate((ad) => {
      const satir = [...document.querySelectorAll("[data-toplama-satiri]")].find((x) => x.textContent?.includes(ad));
      return satir ? { bolumler: satir.querySelector("[data-satirin-bolumleri]")?.textContent ?? "", rakam: [...satir.querySelectorAll("[data-rakam]")].map((x) => x.textContent) } : null;
    }, urun);
  /** Belgelerin, satırlarının ve okutmalarının veritabanındaki tam yazımı */
  const iz = async (belgeler: readonly number[]) =>
    JSON.stringify([
      await sql`SELECT t::text x FROM magaza_stok_belgeleri t WHERE id IN ${sql([...belgeler])} ORDER BY id`,
      await sql`SELECT t::text x FROM magaza_stok_belge_satirlari t WHERE belge_id IN ${sql([...belgeler])} ORDER BY belge_id, urun_id`,
      await sql`SELECT t::text x FROM magaza_stok_okutmalari t WHERE belge_id IN ${sql([...belgeler])} ORDER BY id`,
    ]);

  /** `saat` saat önce okutulup bitirilen, kasanın uyguladığı (ya da onay bekleyen) tam sayım */
  const eskiSayim = async (kim: Kisi, kasa: InstanceType<typeof Kasa>, l: readonly (readonly [urun: number | string, adet: number])[], saat: number, o: { depo?: number; bekler?: true; arada?: () => Promise<unknown> } = {}) => {
    const an = Date.now() - saat * 3_600_000;
    const { id } = await b.belgeAc(kim, kim.branchId, { tur: "sayim", kapsam: "tam", ...(o.depo ? { depo: o.depo } : {}) }, db);
    await sql`UPDATE magaza_stok_belgeleri SET acildi_at = ${new Date(an - 600_000)} WHERE id = ${id}`;
    const olaylar = l.map(([u, adet]) => ({ id: randomUUID(), zaman: new Date(an).toISOString(), adet, ...(typeof u === "string" ? { barkod: u } : { urunId: u }) }));
    await b.okutmalariYaz(kim, id, { cihaz: "telefon-e2e-topla", gonderim: new Date().toISOString(), olaylar }, db);
    await o.arada?.();
    const D = globalThis.Date;
    const simdi = Date.now;
    try {
      // Sayım o gün bitmiştir: sunucunun saati kısa süre geçmişte
      Date.now = () => an + 60_000;
      globalThis.Date = class extends D {
        constructor(...a: unknown[]) {
          super(...((a.length ? a : [an + 60_000]) as [number]));
        }
      } as DateConstructor;
      await b.sayimiBitir(kim, id, db);
    } finally {
      globalThis.Date = D;
      Date.now = simdi;
    }
    await kasa.sonuc(id);
    if (o.bekler) return id;
    await b.sayimiOnayla(kim, id, await bakilmisOnay(b, kim, id, "degistirme", db), db);
    if ((await kasa.uygula(id)) !== "uygulandi") throw new Error(`eski sayım #${id} uygulanmadı`);
    return id;
  };

  try {
    const v = await hazirla(sql);
    const [havlu, kavanoz, runner, mum, kirlent] = v.urun;
    const kasa = new Kasa(db, SUBE, "KASA-e2e-topla", kasaModulleri);
    const kasaTr = new Kasa(db, SUBE_TR, "KASA-e2e-topla-tr", kasaModulleri);
    const once = (saat: number) => Date.now() - saat * 3_600_000;
    const s4 = await eskiSayim(v.mudur, kasa, [[havlu, 5], [kavanoz, 6], [runner, 3], [ean13("628000099999"), 2]], 40);
    kasa.oyna(null, kavanoz, once(35), -2);
    kasa.oyna(null, runner, once(34), -1);
    const s5 = await eskiSayim(v.mudur, kasa, [[havlu, 4], [kavanoz, 3], [mum, 2]], 30);
    kasa.oyna(null, havlu, once(20), -1);
    const d1 = await eskiSayim(v.mudur, kasa, [[havlu, 10]], 28, { depo: v.depo });
    const d2 = await eskiSayim(v.mudur, kasa, [[havlu, 20], [kirlent, 7]], 26, { depo: v.depo });
    const s6 = await eskiSayim(v.mudur, kasa, [[kirlent, 8], [mum, 1]], 3, { bekler: true });
    await kasa.ozet();
    // Türkçe mağaza: aynı yer iki kez sayılmış (ikincide bir ürün yok)
    const t1 = await eskiSayim(v.tr1, kasaTr, v.urunTr.map((u) => [u, 4] as const), 50);
    const t2 = await eskiSayim(v.tr1, kasaTr, v.urunTr.slice(1).map((u) => [u, 5] as const), 20);
    await kasaTr.ozet();
    // Okutmayla bitiş arasında depoya taşınan mal
    const kasaSon = new Kasa(db, SUBE_SON, "KASA-e2e-topla-son", kasaModulleri);
    const [havluSon, kavanozSon, runnerSon, mumSon] = v.urunSon;
    kasaSon.oyna(null, runnerSon, once(45), 10);
    const yeniKod = ean13("628000088888");
    const n1 = await eskiSayim(v.son, kasaSon, [[havluSon, 18], [kavanozSon, 15], [yeniKod, 5], [yeniKod, 4]], 40);
    let transfer = 0;
    const n2 = await eskiSayim(v.son, kasaSon, [[havluSon, 30], [kavanozSon, 30], [mumSon, 4]], 5, {
      bekler: true,
      arada: async () => {
        const an = new Date(Date.now() - 5 * 3_600_000 + 30_000);
        ({ id: transfer } = await b.belgeAc(v.son, SUBE_SON, { tur: "transfer", hedefDepo: v.depoSon }, db));
        await sql`UPDATE magaza_stok_belgeleri SET acildi_at = ${new Date(an.getTime() - 60_000)} WHERE id = ${transfer}`;
        const olaylar = ([[havluSon, 18], [kavanozSon, 15]] as const).map(([urunId, adet]) => ({ id: randomUUID(), zaman: an.toISOString(), adet, urunId }));
        await b.okutmalariYaz(v.son, transfer, { cihaz: "telefon-e2e-topla", gonderim: new Date().toISOString(), olaylar }, db);
        await b.belgeyiTamamla(v.son, transfer, db, null, null, [havluSon, kavanozSon]);
        await sql`UPDATE magaza_stok_belgeleri SET onaylandi_at = ${an} WHERE id = ${transfer}`;
        if ((await kasaSon.uygula(transfer)) !== "uygulandi") throw new Error("transfer uygulanmadı");
      },
    });
    // Sayım bittikten sonra tamamlanan transfer: biri sayılmış, biri okutulmamış iki ürün; kasa henüz uygulamadı
    const { id: gecTransfer } = await b.belgeAc(v.son, SUBE_SON, { tur: "transfer", hedefDepo: v.depoSon }, db);
    await b.okutmalariYaz(v.son, gecTransfer, { cihaz: "telefon-e2e-topla", gonderim: new Date().toISOString(), olaylar: ([[mumSon, 1], [runnerSon, 6]] as const).map(([urunId, adet]) => ({ id: randomUUID(), zaman: new Date().toISOString(), adet, urunId })) }, db);
    await b.belgeyiTamamla(v.son, gecTransfer, db, null, null, [mumSon, runnerSon]);
    const { id: mk } = await b.belgeAc(v.son, SUBE_SON, { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "F-1", tedarikciAdi: "Sample Textiles" }, db);
    await b.okutmalariYaz(v.son, mk, { cihaz: "telefon-e2e-topla", gonderim: new Date().toISOString(), olaylar: [[ean13("628000077777"), 6], [ean13("628000077777"), 4], [kodOf(1), 3]].map(([barkod, adet]) => ({ id: randomUUID(), zaman: new Date().toISOString(), adet: Number(adet), barkod: String(barkod) })) }, db);

    sunucu = sunucuyuAc({ ...yalnizBuAdres(DB_URL), AUTH_SECRET, ADMIN_2FA_OPTIONAL: "1", TZ: "UTC" });
    await bekle(async () => (await fetch(`${BASE}/giris`, { redirect: "manual" })).status < 500, 240_000, "sunucu açılmadı");
    console.log(`Sunucu ${BASE}${GELISTIRME ? " (next dev)" : ""}, Chromium ${tarayici.version()}`);
    if (GELISTIRME) {
      // Sayfalar baştan derlenir: denemenin süreleri derlemeyi beklemesin
      const isin = await oturumlu(v.mudur, BILGISAYAR);
      for (const yol of [SAYIM, TOPLA, `${SAYIM}/${s4}`, BOLUMLER]) await git(isin.s, yol);
      await isin.baglam.close();
    }

    console.log("1. Aç ve önizle (yetkili, 1280, 390 ve 320 px)");
    const m = await oturumlu(v.mudur, BILGISAYAR);
    await listeyiAc(m.s);
    await m.s.click("[data-sayimlari-topla]");
    await m.s.waitForSelector("[data-sayim-topla]", { timeout: SURE });
    denetle((await bolumu(m.s, s4)) === "Section 1" && (await bolumu(m.s, s5)) === "Section 2", "numaralar hazır gelir: Section 1, Section 2");
    denetle(!(await varMi(m.s, "[data-toplanacaklar] input:not([type=checkbox]), [data-toplanacaklar] textarea")), "bölüm adı yazılacak kutu yok");
    denetle(!(await varMi(m.s, `[data-toplanacak-isareti='${s6}']`)) && /Waiting for approval/.test(await metinOf(m.s, `[data-toplanacak='${s6}']`)), "onay bekleyen sayım seçilmez, nedeni yazar");
    const saatOf = async (id: number, dil: string, timeZone: string) => {
      const [r] = await sql<{ an: Date }[]>`SELECT coalesce((SELECT min(zaman) FROM magaza_stok_okutmalari WHERE belge_id = ${id}), acildi_at) an FROM magaza_stok_belgeleri WHERE id = ${id}`;
      return r.an.toLocaleString(dil, { hour: "2-digit", minute: "2-digit", timeZone });
    };
    denetle((await metinOf(m.s, `[data-toplanacak='${s4}']`)).includes(await saatOf(s4, "en-GB", "Africa/Nairobi")), `sayımın saati mağazanın saatidir: ${await saatOf(s4, "en-GB", "Africa/Nairobi")}`);
    const satir = await satirRakamlari(m.s, "Bath Towel Grey");
    denetle(satir?.bolumler === "Section 1: 5 · Section 2: 4" && JSON.stringify(satir.rakam) === JSON.stringify(["−1", "8", "3", "+5"]), `havlu: 5 ve 4, sonra 1 satıldı: 8 (${JSON.stringify(satir)})`);
    denetle(/at least 7, at most 9/.test(await metinOf(m.s, "[data-suphe='cok']")), "arada satılan ve iki bölümde sayılan ürün en az ve en çoğuyla yazar");
    denetle(/Unknown barcode/.test(await metinOf(m.s, "[data-toplanmayan-neden]")), "tanınmayan barkod nedeniyle listelenir");
    denetle(await kapali(m.s, "[data-stogu-topla]"), "bitmemiş sayım varken düğme kapalı");
    denetle(new RegExp(`Count #${s6} is waiting for approval.*“Keep”`).test(await metinOf(m.s, "[data-toplama-engeli]")), "ne yapılacağı yazar");
    await duzen(m.s, "Önizleme 1280 px", "main");
    await ekran(m.s, "1-onizleme-1280-acik-en");
    await bolumListesiniAc(m.s, s5);
    denetle((await listeYazisi(m.s)) === `Section 1 (Count #${s4}) | Section 2 (Count #${s5}) | Add new section: Section 3`, `liste: hazır gelenler sayımlarıyla, sıradaki numara (${await listeYazisi(m.s)})`);
    denetle(/another count's section, the same place was counted twice/.test(await metinOf(m.s, "dialog[open]")), "listede: başka sayımın bölümü aynı yer demektir");
    await duzen(m.s, "Bölüm listesi 1280 px", "dialog[open]");
    await ekran(m.s, "1-liste-1280-acik-en", false);
    await m.s.keyboard.type(kodOf(1), { delay: 4 });
    await m.s.keyboard.press("Enter");
    await new Promise((r) => setTimeout(r, 500));
    denetle((await varMi(m.s, "dialog[open]")) && (await bolumu(m.s, s5)) === "Section 2", "liste açıkken okutulan kod hiçbir şey seçmez");
    await m.s.keyboard.press("Escape");
    await bolumSec(m.s, s5, "Section 1");
    await guncel(m.s);
    denetle(JSON.stringify(await ayniYerYazisi(m.s)) === JSON.stringify([`Same place counted twice: not added, count #${s5} is used`, `Same place counted twice: not added, this one is used instead of count #${s4}`]), `aynı bölüm iki sayımda: ${JSON.stringify(await ayniYerYazisi(m.s))}`);
    // Yenisi geçerliyse stok değişmez, ürün "Değişenler"de yoktur
    await m.s.click("[data-toplama-urunleri] [data-value='hepsi']");
    const ayni = await satirRakamlari(m.s, "Bath Towel Grey");
    denetle(ayni?.bolumler === "Section 1: 4", `aynı yer toplanmaz: havluda yenisinin 4'ü (${JSON.stringify(ayni)})`);
    await duzen(m.s, "Aynı yer iki kez 1280 px", "main");
    await ekran(m.s, "1-ayni-yer-1280-acik-en");
    await bolumSec(m.s, s5, "Section 3");
    await guncel(m.s);
    denetle((await satirRakamlari(m.s, "Bath Towel Grey"))?.bolumler === "Section 1: 5 · Section 3: 4" && !(await ayniYerYazisi(m.s)).length, "yeni bölüm sıradaki numarayla: yine toplanır");
    await bolumSec(m.s, s5, "Section 2");
    await guncel(m.s);
    denetle((await sql`SELECT 1 FROM magaza_depo_bolumleri WHERE branch_id = ${SUBE}`).length === 0 && (await sql`SELECT 1 FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE} AND durum IN ('kasada', 'onaylandi')`).length === 0, "önizleme hiçbir şey yazmadı");
    for (const w of [390, 320]) {
      const t = await oturumlu(v.mudur, telefon(w));
      await listeyiAc(t.s);
      await duzen(t.s, `Sayım listesi ${w} px`, "main");
      await ac(t.s, TOPLA);
      await duzen(t.s, `Önizleme ${w} px`, "main");
      await ekran(t.s, `1-onizleme-${w}-acik-en`);
      await bolumListesiniAc(t.s, s5);
      await duzen(t.s, `Bölüm listesi ${w} px`, "dialog[open]");
      await ekran(t.s, `1-liste-${w}-acik-en`, false);
      await t.s.click("dialog[open] [data-bolum-secenegi]");
      await guncel(t.s);
      denetle((await ayniYerYazisi(t.s)).length === 2, `aynı bölüm iki sayımda ${w} px: ikisinin altında yazar`);
      await duzen(t.s, `Aynı yer iki kez ${w} px`, "main");
      await ekran(t.s, `1-ayni-yer-${w}-acik-en`);
      await t.baglam.close();
    }

    console.log("2. Onay bekleyen sayım önce onaylanır");
    await m.s.click(`[data-toplama-engeli] a[href='${SAYIM}/${s6}']`);
    await m.s.waitForSelector("[data-onay-paneli]", { timeout: SURE });
    await m.s.click("[data-karar='degistirme']");
    for (const o of await m.s.$$("[data-onay-paneli] input[type=checkbox]")) await o.evaluate((e) => (e as HTMLInputElement).click());
    await bekle(async () => !(await kapali(m.s, "[data-onayla]")), 20_000, "onay düğmesi açılmadı");
    await m.s.click("[data-onayla]");
    await m.s.click("[data-onay-onay]");
    await bekle(async () => (await belgeOf(s6)).durum === "onaylandi", 20_000, "#6 onaylanmadı");
    denetle((await kasa.uygula(s6)) === "uygulandi", "kasa #6'yı uyguladı");
    await kasa.ozet();

    console.log("3. Topla");
    const oncekiler = [s4, s5, s6];
    const izi = await iz(oncekiler);
    await ac(m.s, TOPLA);
    denetle((await m.s.isChecked(`[data-toplanacak-isareti='${s6}']`)) && (await bolumu(m.s, s6)) === "Section 3", "üçüncü sayım işaretli gelir: Section 3");
    denetle(!(await kapali(m.s, "[data-stogu-topla]")), "düğme açıldı");
    await ekran(m.s, "3-toplanacak-1280-acik-en");
    // Aynı anda iki basış
    await m.s.evaluate(() => {
      const d = document.querySelector<HTMLButtonElement>("[data-stogu-topla]")!;
      d.click();
      d.click();
    });
    await m.s.waitForURL(/\/sayim\/\d+$/, { timeout: SURE });
    const toplam = belgeNo(m.s);
    await m.s.waitForSelector("[data-toplama-belgesi='kasada']", { timeout: SURE });
    denetle((await sql`SELECT 1 FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE} AND durum = 'kasada'`).length === 1, "iki basışta tek belge");
    denetle(/20 minutes/.test(await metinOf(m.s, "[data-toplama-belgesi]")), "ne kadar süreceği yazar");
    await duzen(m.s, "Toplama kasaya giderken 1280 px", "main");
    await ekran(m.s, "3-kasada-1280-acik-en");
    await kasa.sonuc(toplam);
    denetle((await belgeOf(toplam)).durum === "onaylandi" && (await belgeOf(toplam)).onaylayan_id === v.mudur.id, "kasanın yanıtıyla önizlemedeki onay geçti");
    // Kasa uygularken bir havlu daha satıldı: bir kez düşer
    kasa.oyna(null, havlu, Date.now(), -1);
    denetle((await kasa.uygula(toplam)) === "uygulandi", "kasa toplamayı kabul etti");
    denetle(kasa.stok(null, havlu) === 7, `havlu 5 + 4 − 2 satış = 7 (${kasa.stok(null, havlu)})`);
    denetle((await iz(oncekiler)) === izi, "eski sayımlar, satırları ve okutmaları bayt bayt aynı");
    await kasa.ozet();
    for (const [w, tema] of [[1280, "light"], [390, "dark"], [320, "light"]] as const) {
      const t = await oturumlu(v.mudur, w === 1280 ? BILGISAYAR : telefon(w, { colorScheme: tema }));
      await git(t.s, `${SAYIM}/${toplam}`);
      await t.s.waitForSelector("[data-toplama-belgesi='uygulandi']", { timeout: SURE });
      const l = await metinOf(t.s, "main");
      denetle(/In sections/.test(l) && /Section 1: 5 · Section 2: 4/.test(l) && !/Reopen count/.test(l), `belge ${w} px: bölümler ve toplam yazar, saymaya devam yok`);
      await duzen(t.s, `Toplama belgesi ${w} px`, "main");
      await ekran(t.s, `3-belge-${w}-${tema === "dark" ? "koyu" : "acik"}-en`);
      await t.baglam.close();
    }
    await ac(m.s, TOPLA);
    denetle((await kapali(m.s, "[data-stogu-topla]")) && /already added up/.test(await metinOf(m.s, "[data-toplama-eksigi]")), "aynı sayımlar ikinci kez yazılmaz");
    denetle((await bolumu(m.s, s6)) === "Section 3" && !(await m.s.evaluate((x) => !!document.querySelector(x), `[data-toplanacak-isareti='${toplam}']`)), "önceki toplamanın seçimleri gelir, toplamanın kendisi seçilmez");
    await git(m.s, BOLUMLER);
    await bekle(async () => (await metinOf(m.s, "main")).includes("Section 3"), SURE, "bölümler sayfası gelmedi");
    denetle(/Section 1[^]*Section 2[^]*Section 3/.test(await metinOf(m.s, "main")), "bölümler sayfasında üç bölüm");
    const adiDegistir = async (eski: string, ad: string) => {
      const [r] = await sql<{ id: number }[]>`SELECT id FROM magaza_depo_bolumleri WHERE branch_id = ${SUBE} AND depo_id IS NULL AND ad = ${eski}`;
      await bolumKaydet(v.mudur, SUBE, null, { id: r.id, ad }, db);
    };
    await adiDegistir("Section 1", "Window");
    await ac(m.s, TOPLA);
    denetle((await bolumu(m.s, s4)) === "Window", "sonradan değişen ad toplama ekranında da yenidir");
    await bolumListesiniAc(m.s, s4);
    denetle((await listeYazisi(m.s)) === `Section 2 (Count #${s5}) | Section 3 (Count #${s6}) | Window (Count #${s4}) | Add new section: Section 4`, `adı değişen bölümün numarası yeniden önerilmez (${await listeYazisi(m.s)})`);
    await m.s.keyboard.press("Escape");
    // Ekran açık dururken adı değişen bölüm: seçim o bölümde kalır
    await adiDegistir("Section 2", "Aisle 2");
    await m.s.click(`[data-toplanacak-isareti='${s6}']`);
    await guncel(m.s);
    await m.s.click("[data-toplama-urunleri] [data-value='hepsi']");
    denetle(/Window: 5 · Aisle 2: 4/.test((await satirRakamlari(m.s, "Bath Towel Grey"))?.bolumler ?? "") && (await sql`SELECT 1 FROM magaza_depo_bolumleri WHERE branch_id = ${SUBE} AND depo_id IS NULL`).length === 3, "açık duran ekranda adı değişen bölüm o bölümdür");
    await listeyiAc(m.s);
    denetle(new RegExp(`Total of earlier counts: #${s4}, #${s5}, #${s6}`).test(await metinOf(m.s, "main")), "listede toplama ve sayımları yazar");
    await ekran(m.s, "3-liste-1280-acik-en");

    console.log("4. Depo ayrı toplanır");
    await ac(m.s, TOPLA);
    denetle((await m.s.$$("[data-toplama-yerleri] a")).length === 2, "iki yer ayrı ayrı seçilir");
    await m.s.click("[data-toplama-yerleri] a:not([aria-current])");
    await m.s.waitForSelector(`[data-toplanacak='${d1}']`, { timeout: SURE });
    denetle(!(await varMi(m.s, `[data-toplanacak='${s4}']`)) && (await varMi(m.s, `[data-toplanacak='${d2}']`)), "depoda yalnız deponun sayımları");
    denetle((await satirRakamlari(m.s, "Bath Towel Grey"))?.bolumler === "Section 1: 10 · Section 2: 20", "depodaki havlu 10 ve 20");
    await duzen(m.s, "Depo 1280 px", "main");
    await ekran(m.s, "4-depo-1280-acik-en");
    // Bölümleri değiştirilip iptal edilen toplama: seçilenler geri gelir, ikinci bölüm takımı açılmaz
    // Ekran açıkken "Section 3" başka yer için açıldı: listede hâlâ yenidir, seçilince sıradaki numara verilir ve bu yazar
    await bolumKaydet(v.mudur, SUBE, v.depo, { ad: "Section 3" }, db);
    await bolumSec(m.s, d1, "Section 3");
    await bekle(async () => (await bolumu(m.s, d1)) === "Section 4", SURE, "başka yerin numarası bırakılmadı");
    await guncel(m.s);
    denetle(/Section 3 was opened for another place in the meantime/.test(await metinOf(m.s, `[data-birakilan-numara='${d1}']`)), "numaranın neden değiştiği yazar");
    denetle((await satirRakamlari(m.s, "Bath Towel Grey"))?.bolumler === "Section 4: 10 · Section 2: 20", "iki sayımın adedi de durur");
    await ekran(m.s, "4-numara-alindi-1280-acik-en");
    await m.s.click("[data-stogu-topla]");
    await m.s.waitForURL(/\/sayim\/\d+$/, { timeout: SURE });
    const iptal = belgeNo(m.s);
    await b.belgeyiIptalEt(v.mudur, iptal, "Section names are wrong", db);
    await ac(m.s, `${TOPLA}?yer=${v.depo}`);
    await m.s.waitForSelector(`[data-toplanacak='${d1}']`, { timeout: SURE });
    denetle((await bolumu(m.s, d1)) === "Section 4" && (await bolumu(m.s, d2)) === "Section 2", "iptal edilen toplamanın bölümleri geri gelir");
    denetle(new RegExp(`come from total #${iptal}`).test(await metinOf(m.s, "main")), "bölümlerin nereden geldiği yazar");
    await ekran(m.s, "4-iptalden-sonra-1280-acik-en");
    await m.s.click("[data-stogu-topla]");
    await m.s.waitForURL(/\/sayim\/\d+$/, { timeout: SURE });
    const depoToplami = belgeNo(m.s);
    denetle((await sql`SELECT 1 FROM magaza_depo_bolumleri WHERE depo_id = ${v.depo}`).length === 3, "ikinci bölüm takımı açılmadı");
    await kasa.sonuc(depoToplami);
    denetle((await kasa.uygula(depoToplami)) === "uygulandi" && kasa.stok(v.depo, havlu) === 30 && kasa.stok(null, havlu) === 7, "depo 30, mağaza yine 7");

    console.log("5. Türkçe mağaza, 320 px, koyu");
    for (const [w, tema] of [[1280, "light"], [390, "light"], [320, "dark"]] as const) {
      const g = await oturumlu(v.tr1, w === 1280 ? { ...BILGISAYAR, locale: "tr-TR" } : telefon(w, { colorScheme: tema, locale: "tr-TR" }));
      await ac(g.s, TOPLA);
      denetle((await bolumu(g.s, t1)) === "1. bölüm" && (await bolumu(g.s, t2)) === "2. bölüm", `numaralar hazır gelir (Türkçe ${w} px)`);
      await bolumListesiniAc(g.s, t2);
      denetle((await listeYazisi(g.s)) === `1. bölüm (Sayım #${t1}) | 2. bölüm (Sayım #${t2}) | Yeni bölüm ekle: 3. bölüm`, `liste (Türkçe ${w} px): ${await listeYazisi(g.s)}`);
      await duzen(g.s, `Bölüm listesi (Türkçe) ${w} px`, "dialog[open]", true);
      await ekran(g.s, `5-liste-${w}-${tema === "dark" ? "koyu" : "acik"}-tr`, false);
      await g.s.click("dialog[open] [data-bolum-secenegi]");
      await guncel(g.s);
      denetle(JSON.stringify(await ayniYerYazisi(g.s)) === JSON.stringify([`Aynı yer iki kez sayıldı: toplanmaz, sayım #${t2} geçerli`, `Aynı yer iki kez sayıldı: toplanmaz, sayım #${t1} yerine bu geçerli`]), `aynı bölüm iki sayımda: aynı yer iki kez sayıldı yazar (Türkçe ${w} px)`);
      denetle(!(await varMi(g.s, "[data-soru^='ayni']")) && !(await kapali(g.s, "[data-stogu-topla]")), "ayrıca sorulmaz, düğme açık");
      await duzen(g.s, `Aynı yer iki kez (Türkçe) ${w} px`, "main", true);
      await ekran(g.s, `5-ayni-yer-${w}-${tema === "dark" ? "koyu" : "acik"}-tr`);
      await g.baglam.close();
    }
    const t = await oturumlu(v.tr1, telefon(320, { colorScheme: "dark", locale: "tr-TR" }));
    await ac(t.s, TOPLA);
    denetle(/Aynı yer iki kez mi sayıldı/.test(await metinOf(t.s, "[data-sorular]")), "aynı ürünleri bulan iki sayım sorulur");
    denetle((await kapali(t.s, "[data-stogu-topla]")) && /soruyu yanıtlayın/.test(await metinOf(t.s, "[data-toplama-eksigi]")), "yanıtlanmadan toplanmaz");
    await duzen(t.s, "Soru (Türkçe) 320 px", "main", true);
    await ekran(t.s, "5-soru-320-koyu-tr");
    const secenek = await t.s.evaluate(() => [...document.querySelectorAll("[data-yanit-secenegi]")].map((x) => x.getAttribute("data-yanit-secenegi")));
    denetle(secenek.length === 2, `iki yanıt (${secenek.join(", ")})`);
    await t.s.click("[data-yanit-secenegi='ayni']");
    await guncel(t.s);
    denetle((await bolumu(t.s, t1)) === "2. bölüm" && (await bolumu(t.s, t2)) === "2. bölüm" && (await kapali(t.s, `[data-bolum-yeri='${t1}'] [data-bolum-secici]`)) && !(await kapali(t.s, `[data-bolum-yeri='${t2}'] [data-bolum-secici]`)), "eski sayım yenisinin bölümünü alır, kendi seçimi kapanır");
    denetle((await ayniYerYazisi(t.s))[0] === `Aynı yer iki kez sayıldı: toplanmaz, sayım #${t2} geçerli`, "hangisinin geçerli olduğu yazar");
    denetle(/yeni sayımında bulunmadı/.test(await metinOf(t.s, "[data-onizleme]")), "yalnız eskisinde bulunan ürün listelenir");
    denetle(!(await kapali(t.s, "[data-stogu-topla]")), "yanıtlanınca düğme açılır");
    await duzen(t.s, "Yanıtlanmış (Türkçe) 320 px", "main", true);
    await ekran(t.s, "5-yanitlanmis-320-koyu-tr");
    await t.s.click("[data-stogu-topla]");
    await t.s.waitForURL(/\/sayim\/\d+$/, { timeout: SURE });
    const tr = belgeNo(t.s);
    // Toplayanın yetkisi kasa yanıtlamadan alındı
    await sql`UPDATE users SET active = false WHERE id = ${v.tr1.id}`;
    await kasaTr.sonuc(tr);
    const t2s = await oturumlu(v.tr2, telefon(320, { colorScheme: "dark", locale: "tr-TR" }));
    await git(t2s.s, `${SAYIM}/${tr}`);
    await t2s.s.waitForSelector("[data-toplamayi-onayla]", { timeout: SURE });
    denetle((await ozellikOf(t2s.s, "[data-toplama-belgesi]", "data-engel")) === "kisi" && /yetkisi bu arada değişti/.test(await metinOf(t2s.s, "[data-toplama-belgesi]")), "onayın neden beklediği yazar");
    denetle(!/Saymaya devam/.test(await metinOf(t2s.s, "main")), "toplamada saymaya devam yok");
    await duzen(t2s.s, "Onay bekleyen toplama (Türkçe) 320 px", "main", true);
    await ekran(t2s.s, "5-onay-bekliyor-320-koyu-tr");
    await t2s.s.click("[data-toplamayi-onayla]");
    await bekle(async () => (await belgeOf(tr)).durum === "onaylandi", 20_000, "ikinci yetkili onaylayamadı");
    denetle((await kasaTr.uygula(tr)) === "uygulandi", "kasa uyguladı");
    denetle(kasaTr.stok(null, v.urunTr[0]) === 4 && kasaTr.stok(null, v.urunTr[1]) === 5, `aynı yer toplanmadı: yenisi 5, yalnız eskisinde olan 4 (${kasaTr.stok(null, v.urunTr[0])}, ${kasaTr.stok(null, v.urunTr[1])})`);
    const p = await oturumlu(v.p, telefon(390));
    await git(p.s, TOPLA);
    await bekle(async () => !new URL(p.s.url()).pathname.endsWith("/topla"), SURE, "personel toplama ekranında kaldı");
    denetle(!(await varMi(p.s, "[data-sayim-topla]")), "personel ekrana giremez");
    await listeyiAc(p.s);
    denetle(!(await varMi(p.s, "[data-sayimlari-topla]")), "personelde düğme yok");

    console.log("6. Sayım sürerken taşınan mal ve sonradan eklenen barkod");
    const n = await oturumlu(v.son, BILGISAYAR);
    const nt = await oturumlu(v.son, telefon(320, { colorScheme: "dark" }));
    denetle(kasaSon.stok(null, havluSon) === 0 && kasaSon.stok(v.depoSon, havluSon) === 18, "transferden sonra mağaza 0, depo 18");
    await git(n.s, `${SAYIM}/${n2}`);
    await n.s.waitForSelector(`[data-sonraki-belge='${transfer}']`, { timeout: SURE });
    for (const o of await n.s.$$("[data-onay-paneli] input[type=checkbox]")) await o.evaluate((e) => (e as HTMLInputElement).click());
    denetle(await kapali(n.s, "[data-onayla]"), "taşınan malın sorusu yanıtlanmadan onaylanmaz");
    await duzen(n.s, "Belge sorusu 1280 px", "main");
    await ekran(n.s, "6-belge-sorusu-1280-acik-en");
    await git(nt.s, `${SAYIM}/${n2}`);
    await nt.s.waitForSelector(`[data-sonraki-belge='${transfer}']`, { timeout: SURE });
    await duzen(nt.s, "Belge sorusu 320 px", "main");
    await ekran(nt.s, "6-belge-sorusu-320-koyu-en");
    await n.s.click(`[data-belge-yaniti='${transfer}:hayir']`);
    await bekle(async () => (await n.s.isChecked(`[data-belge-yaniti='${transfer}:hayir']`)) && (await sql`SELECT 1 FROM magaza_stok_belge_satirlari WHERE belge_id = ${n2} AND beklenen = 0 AND urun_id IN (${havluSon}, ${kavanozSon})`).length === 2, 20_000, "yanıt yazılmadı");
    const gec = `[data-belge-yaniti='${gecTransfer}:hayir']`;
    await bekle(async () => !(await n.s.evaluate((q) => document.querySelector(q)?.getAttribute("aria-disabled") ?? null, gec)), 20_000, "ikinci soru açılmadı");
    await n.s.click(gec);
    await n.s.waitForSelector(`[data-belge-kasada='${gecTransfer}']`, { timeout: 20_000 });
    denetle(await kapali(n.s, "[data-onayla]"), "yanıt yazılırken Onayla kapalı");
    await n.s.click("[data-karar='sifirla']");
    await n.s.waitForSelector("[data-onay-noktasi='sifirla_bekler']", { timeout: 20_000 });
    // Yanıtın yeni sürümü gelince işaretler sıfırlanır: önce sayfanın yenilenmesi beklenir
    await bekle(async () => /once the till has applied the document/.test(await metinOf(n.s, "[data-onay-paneli]")), 20_000, "kasanın beklendiği yazmadı");
    for (const o of await n.s.$$("[data-onay-paneli] input[type=checkbox]")) await o.evaluate((e) => void ((e as HTMLInputElement).checked || (e as HTMLInputElement).click()));
    denetle((await kapali(n.s, "[data-onayla]")) && /once the till has applied the document/.test(await metinOf(n.s, "[data-onay-paneli]")), "kasa belgeyi uygulamadan onaylanmaz, nedeni yazar");
    await duzen(n.s, "Kasayı bekleyen belge 1280 px", "main");
    await ekran(n.s, "6-kasayi-bekleyen-1280-acik-en");
    await git(nt.s, `${SAYIM}/${n2}`);
    await nt.s.waitForSelector(`[data-belge-kasada='${gecTransfer}']`, { timeout: SURE });
    await nt.s.click("[data-karar='sifirla']");
    await duzen(nt.s, "Kasayı bekleyen belge 320 px", "main");
    await ekran(nt.s, "6-kasayi-bekleyen-320-koyu-en");
    denetle((await kasaSon.uygula(gecTransfer)) === "uygulandi", "kasa ikinci transferi uyguladı");
    await git(n.s, `${SAYIM}/${n2}`);
    await n.s.waitForSelector("[data-karar='sifirla']", { timeout: SURE });
    denetle(!(await varMi(n.s, "[data-belge-kasada]")), "kasa uygulayınca beklenmez");
    await n.s.click("[data-karar='sifirla']");
    denetle(/wipes the stock of 1 product \(4 pcs\)/.test(await metinOf(n.s, "[data-onay-noktasi='sifirla']")), `10 adetten 6'sı depoya gitti, 4'ü silinir: ${await metinOf(n.s, "[data-onay-noktasi='sifirla']")}`);
    await bekle(async () => {
      for (const o of await n.s.$$("[data-onay-paneli] input[type=checkbox]")) await o.evaluate((e) => void ((e as HTMLInputElement).checked || (e as HTMLInputElement).click()));
      return !(await kapali(n.s, "[data-onayla]"));
    }, 20_000, "yanıttan sonra onay düğmesi açılmadı");
    await ekran(n.s, "6-yanitlanmis-1280-acik-en");
    await n.s.click("[data-onayla]");
    await n.s.click("[data-onay-onay]");
    await bekle(async () => (await belgeOf(n2)).durum === "onaylandi", 20_000, "sayım onaylanmadı");
    denetle((await kasaSon.uygula(n2)) === "uygulandi", "kasa sayımı uyguladı");
    denetle([kasaSon.stok(null, havluSon), kasaSon.stok(null, kavanozSon), kasaSon.stok(v.depoSon, havluSon), kasaSon.stok(v.depoSon, kavanozSon)].join() === "30,30,18,15", `mağaza 30 ve 30, depo 18 ve 15 (${[kasaSon.stok(null, havluSon), kasaSon.stok(null, kavanozSon), kasaSon.stok(v.depoSon, havluSon), kasaSon.stok(v.depoSon, kavanozSon)].join()})`);
    const gecStok = [kasaSon.stok(null, mumSon), kasaSon.stok(null, runnerSon), kasaSon.stok(v.depoSon, mumSon), kasaSon.stok(v.depoSon, runnerSon)].join();
    denetle(gecStok === "4,0,1,6", `sayılan mum 4, okutulmayan örtü 0; depoda 1 ve 6 (${gecStok})`);
    await kasaSon.ozet();

    const bilinmeyenler = `${SAYIM}/${n1}?suzgec=bilinmeyen`;
    await git(n.s, bilinmeyenler);
    await n.s.waitForSelector("[data-bilinmeyenler]", { timeout: SURE });
    denetle(/count is approved, so they didn't go into stock/.test(await metinOf(n.s, "[data-suzgec-aciklamasi]")) && !/matched automatically/.test(await metinOf(n.s, "main")), "uygulanmış sayım, ürünün kendiliğinden eşleşeceğini söylemez");
    await n.s.click("[data-bilinmeyenler] [data-urun-ekle]");
    await n.s.waitForSelector("input[name='ad']", { timeout: SURE });
    await sql`INSERT INTO perakende_urunler (branch_id, ad, barkod, kategori_yolu, satis_birimi, fiyat) VALUES (${SUBE_SON}, 'Vase Blue', ${yeniKod}, 'Living', 'adet', 250000)`;
    const [{ id: vazo }] = await sql<{ id: number }[]>`SELECT id FROM perakende_urunler WHERE branch_id = ${SUBE_SON} AND barkod = ${yeniKod}`;
    for (const [s, ad] of [[n.s, "1280-acik"], [nt.s, "320-koyu"]] as const) {
      await git(s, bilinmeyenler);
      await s.waitForSelector("[data-artik-urunlerde]", { timeout: SURE });
      denetle(/1 of 1 barcode is now in the catalogue/.test(await metinOf(s, "[data-taninan-barkodlar]")) && /Now in the catalogue: Vase Blue/.test(await metinOf(s, "[data-bilinmeyenler]")) && !(await varMi(s, "[data-bilinmeyenler] [data-urun-ekle]")), `eklenen barkod adıyla işaretli, Ürün ekle yok (${ad})`);
      await duzen(s, `Bilinmeyen listesi ${ad}`, "main");
      await ekran(s, `6-bilinmeyen-${ad}-en`);
      await ac(s, TOPLA);
      denetle((await metinOf(s, "[data-yazilacak-yer]")) === "Goes into: Shop floor", `yazılacak yer: ${await metinOf(s, "[data-yazilacak-yer]")}`);
      denetle(/1 barcode \(9 pieces\)/.test(await metinOf(s, `[data-toplanacak='${n1}']`)) && /1 barcode \(9 pieces\)/.test(await metinOf(s, "[data-onizleme] [data-taninan-barkodlar]")), `sonradan eklenen barkod ve adedi yazar (${ad})`);
      const r = await satirRakamlari(s, "Vase Blue");
      denetle(JSON.stringify(r?.rakam) === JSON.stringify(["0", "9", "0", "+9"]) && /9 pieces from a barcode added later/.test(r?.bolumler ?? ""), `vazo 9 yazılacak (${JSON.stringify(r)})`);
      denetle((await satirRakamlari(s, "Bath Towel Grey")) === null, "transferle taşınan ürünün stoğu değişmez, değişenlerde yok");
      await duzen(s, `Sonradan eklenenle önizleme ${ad}`, "main");
      await ekran(s, `6-onizleme-${ad}-en`);
    }
    // Sayılan vazonun 5'i, ürünü eklendikten sonra açılan mal kabulde de okutuldu; aynı teslimatın 2 mumu da
    // sayılanların içindeydi, 4 havlusu ise sayılmayan bir rafa kondu
    const { id: fis } = await b.belgeAc(v.son, SUBE_SON, { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "GRN-7", tedarikciAdi: "Lamu Textiles" }, db);
    await b.okutmalariYaz(v.son, fis, { cihaz: "telefon-e2e-topla", gonderim: new Date().toISOString(), olaylar: [{ id: randomUUID(), zaman: new Date().toISOString(), adet: 5, urunId: vazo }, { id: randomUUID(), zaman: new Date().toISOString(), adet: 4, urunId: havluSon }, { id: randomUUID(), zaman: new Date().toISOString(), adet: 2, urunId: mumSon }] }, db);
    for (const [s, ad] of [[n.s, "1280-acik"], [nt.s, "320-koyu"]] as const) {
      await ac(s, TOPLA);
      denetle(new RegExp(`Goods receipt #${fis} isn't complete yet, and 3 products added up here \\(11 pieces\\) are scanned there too`).test(await metinOf(s, "[data-acik-mal]")), `tamamlanmamış mal kabul yazar (${ad})`);
      await duzen(s, `Açık mal kabul notu ${ad}`, "main");
      await ekran(s, `6-acik-mal-kabul-${ad}-en`);
    }
    await b.belgeyiTamamla(v.son, fis, db, null, null, [vazo, havluSon, mumSon]);
    denetle((await kasaSon.uygula(fis)) === "uygulandi" && kasaSon.stok(null, vazo) === 5, "kasa mal kabulü uyguladı, vazo 5");
    await kasaSon.ozet();
    for (const [s, ad] of [[nt.s, "320-koyu"], [n.s, "1280-acik"]] as const) {
      await ac(s, TOPLA);
      denetle(!(await varMi(s, "[data-acik-mal]")) && new RegExp(`#${fis}`).test(await metinOf(s, "[data-sorular]")) && (await kapali(s, "[data-stogu-topla]")), `tamamlanınca soru olur, yanıtsız toplanmaz (${ad})`);
      await duzen(s, `Mal kabul sorusu ${ad}`, "main");
      await ekran(s, `6-mal-kabul-sorusu-${ad}-en`);
    }
    for (const [s, ad] of [[nt.s, "320-koyu"], [n.s, "1280-acik"]] as const) {
      denetle(!(await varMi(s, "[data-urun-urun]")), `yanıtlanmadan ürün listesi yok (${ad})`);
      await s.click("[data-yanit-secenegi='yerine']");
      await guncel(s);
      denetle(/Not the same for every product\? Mark them one by one/.test(await metinOf(s, "[data-urun-urun] summary")), `yanıtlanınca ürün ürün işaretleme açılabilir (${ad})`);
      await s.click("[data-urun-urun] summary");
      const l = await metinOf(s, "[data-urun-urun]");
      denetle(/Vase Blue\s*5 received, 9 counted/.test(l) && /Bath Towel Grey\s*4 received, 48 counted/.test(l) && /went to a shelf that wasn't counted/.test(l), `ürünler geleni ve sayılanıyla yazar (${l})`);
      await s.click(`[data-fis-urunu='${havluSon}']`);
      await guncel(s);
      denetle((await s.isChecked(`[data-fis-urunu='${havluSon}']`)) && /1 product answered separately/.test(await metinOf(s, "[data-urun-urun] summary")), `havlu ayrı yanıtlandı, liste açık kaldı (${ad})`);
      await duzen(s, `Ürün ürün yanıt ${ad}`, "main");
      await ekran(s, `6-urun-urun-${ad}-en`);
    }
    // Mum yalnız ikinci sayımda, havlu ikisinde de bulundu: o çıkarılıp yanıt verilirse, geri alınınca yanıt onlara sessizce geçmez;
    // yalnız ilk sayımda bulunan vazonun işareti durur
    await ac(nt.s, TOPLA);
    await nt.s.click(`[data-toplanacak-isareti='${n2}']`);
    await guncel(nt.s);
    await nt.s.click(`[data-soru='fis-${fis}'] [data-yanit-secenegi='yerine']`);
    await guncel(nt.s);
    await nt.s.click("[data-urun-urun] summary");
    denetle(!/Candle/.test(await metinOf(nt.s, "[data-urun-urun]")), "ikinci sayım yokken mum sorulmaz");
    for (const u of [havluSon, vazo]) await nt.s.click(`[data-fis-urunu='${u}']`);
    await nt.s.click(`[data-toplanacak-isareti='${n2}']`);
    await guncel(nt.s);
    denetle(/Your earlier answer doesn't cover 2 products: Bath Towel Grey, [^.]*Candle/.test(await metinOf(nt.s, "[data-yeni-urun]")) && (await kapali(nt.s, "[data-stogu-topla]")) && !(await nt.s.isChecked(`[data-soru='fis-${fis}'] [data-yanit-secenegi='yerine']`)), `geri alınınca havlu ve mum adıyla yeniden sorulur (${await metinOf(nt.s, `[data-soru='fis-${fis}']`)})`);
    await duzen(nt.s, "Yeniden sorulan belge 320-koyu", "main");
    await ekran(nt.s, "6-yeniden-soru-320-koyu-en");
    await nt.s.click(`[data-soru='fis-${fis}'] [data-yanit-secenegi='yerine']`);
    await guncel(nt.s);
    denetle(/1 product answered separately/.test(await metinOf(nt.s, "[data-urun-urun] summary")) && !(await kapali(nt.s, "[data-stogu-topla]")), "aynı yanıt verilince toplanabilir");
    await nt.s.click("[data-urun-urun] summary");
    denetle((await nt.s.isChecked(`[data-fis-urunu='${vazo}']`)) && !(await nt.s.isChecked(`[data-fis-urunu='${havluSon}']`)), "vazonun işareti durur, yeniden sorulan havlununki kalkar");
    await nt.s.setViewportSize({ width: 390, height: 844 });
    await duzen(nt.s, "Ürün ürün yanıt 390-koyu", "main");
    await ekran(nt.s, "6-urun-urun-390-koyu-en");
    await nt.s.setViewportSize({ width: 320, height: 760 });
    const vazoSatiri = (await satirRakamlari(n.s, "Vase Blue"))?.rakam;
    denetle(JSON.stringify(vazoSatiri) === JSON.stringify(["0", "9", "5", "+4"]), `sayılan 9'un 5'i girilmişti: +4 (${JSON.stringify(vazoSatiri)})`);
    await bekle(async () => !(await kapali(n.s, "[data-stogu-topla]")), 20_000, "yanıttan sonra toplama düğmesi açılmadı");
    await n.s.click("[data-stogu-topla]");
    await n.s.waitForURL(/\/sayim\/\d+$/, { timeout: SURE });
    const sonToplam = belgeNo(n.s);
    await kasaSon.sonuc(sonToplam);
    denetle((await kasaSon.uygula(sonToplam)) === "uygulandi", "kasa toplamayı uyguladı");
    const stoklar = [kasaSon.stok(null, vazo), kasaSon.stok(null, havluSon), kasaSon.stok(null, kavanozSon), kasaSon.stok(v.depoSon, havluSon), kasaSon.stok(v.depoSon, kavanozSon)].join();
    denetle([kasaSon.stok(null, mumSon), kasaSon.stok(null, runnerSon)].join() === "4,0", "toplama sıfırlanan ürünü geri getirmez");
    denetle(stoklar === "9,34,30,18,15", `vazo 9, mağaza 30 + sonra gelen 4 ve 30, depo 18 ve 15 (${stoklar})`);

    const MK = "/panel/magaza/mal-kabul";
    for (const [s, ad] of [[n.s, "1280-acik"], [nt.s, "320-koyu"]] as const) {
      await git(s, MK);
      await bekle(async () => /unknown barcode/.test(await metinOf(s, "main")), SURE, "mal kabul listesi gelmedi");
      const l = await metinOf(s, "main");
      denetle(/1 product, 13 units/.test(l) && /1 unknown barcode \(10 units\)/.test(l), `mal kabul listesi: 1 ürün, 13 adet; 1 bilinmeyen barkod, 10 adet (${ad})`);
      await duzen(s, `Mal kabul listesi ${ad}`, "main");
      await ekran(s, `6-mal-kabul-listesi-${ad}-en`);
    }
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
