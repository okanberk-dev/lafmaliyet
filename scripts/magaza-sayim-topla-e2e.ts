/**
 * Önceki sayımları toplamanın gerçek tarayıcı denemesi (docs/MAGAZA-STOK.md §16 › Önceki sayımları toplama). Kasa zamanlı benzetimle
 * öykünülür (tests/helpers/zamanli-kasa.ts); eski sayımlar veri katmanıyla, geçmiş saatlerle açılıp kasada uygulanır.
 *
 * 1. İngilizce mağaza (İç depolar açık), yetkili (1280 px): iki uygulanmış, bir onay bekleyen tam sayım. Listedeki "Add up counts" ile
 *    açılır; adlar hazır gelir, kayıtlı raf notu önerilir, havlunun iki bölümü ve toplamı yazar. Önizleme hiçbir şey yazmaz.
 * 2. Onay bekleyen sayım düğmeyi kapatır; bağlantısıyla gidilir, "Keep" ile onaylanır, kasa uygulayınca işaretli gelir.
 * 3. Tek basışla toplanır (iki kez basılsa da tek belge); kasanın yanıtıyla onay kendiliğinden geçer, kasa uygular. Eski belgeler,
 *    satırları ve okutmaları bayt bayt aynıdır. Aynı sayımlar ikinci kez yazılmaz. Bölümün adı sonra değişir.
 * 4. Depo ayrı toplanır, Mağaza'nın stoğu değişmez.
 * 5. Türkçe mağaza (koyu, 320 px): aynı yer iki kez sayılmış; soru yanıtlanmadan düğme açılmaz. Toplayanın yetkisi arada alınınca
 *    belge nedenini yazar, başka yetkili "Onayla" der. Personel ekrana giremez.
 * İptal edilen toplamanın adları geri gelir. Ad kutusunda okutulan kod ada girmez. Sunucu canlıdaki gibi UTC'de çalışır, sayımların saati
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
const EPOSTALAR = ["e2e-topla-mudur@ornek.test", "e2e-topla-tr1@ornek.test", "e2e-topla-tr2@ornek.test", "e2e-topla-p@ornek.test"];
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
  fill(s: string, v: string): Promise<void>;
  inputValue(s: string): Promise<string>;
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
    await sql`DELETE FROM magaza_depolari WHERE branch_id = ${sube}`;
  }
  await sql`DELETE FROM users WHERE email IN ${sql(EPOSTALAR)}`;
  const kisi = async (name: string, email: string, role: Kisi["role"], branchId: string): Promise<Kisi> => {
    const [r] = await sql<{ id: number; session_version: number }[]>`INSERT INTO users (name, email, role, branch_id, password_hash) VALUES (${name}, ${email}, ${role}, ${branchId}, 'x') RETURNING id, session_version`;
    return { id: r.id, name, role, branchId, sv: r.session_version };
  };
  for (const [id, ad, ulke, para, dil, sira, ozellikler] of [
    [SUBE, "Karen counts E2E", "KE", "KES", "en", 61, ["barkod", "varyant", "stok", "malkabul", "sayim", "icdepo"]],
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
  const eskiSayim = async (kim: Kisi, kasa: InstanceType<typeof Kasa>, l: readonly (readonly [urun: number | string, adet: number])[], saat: number, o: { depo?: number; raf?: string; bekler?: true } = {}) => {
    const an = Date.now() - saat * 3_600_000;
    const { id } = await b.belgeAc(kim, kim.branchId, { tur: "sayim", kapsam: "tam", ...(o.depo ? { depo: o.depo } : {}) }, db);
    await sql`UPDATE magaza_stok_belgeleri SET acildi_at = ${new Date(an - 600_000)} WHERE id = ${id}`;
    const olaylar = l.map(([u, adet]) => ({ id: randomUUID(), zaman: new Date(an).toISOString(), adet, ...(typeof u === "string" ? { barkod: u } : { urunId: u }), ...(o.raf ? { bolum: o.raf } : {}) }));
    await b.okutmalariYaz(kim, id, { cihaz: "telefon-e2e-topla", gonderim: new Date().toISOString(), olaylar }, db);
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
    const s4 = await eskiSayim(v.mudur, kasa, [[havlu, 5], [kavanoz, 6], [runner, 3], [ean13("628000099999"), 2]], 40, { raf: "Shelf by the door" });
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
    denetle((await m.s.inputValue(`[data-bolum-adi='${s4}']`)) === "Section 1" && (await m.s.inputValue(`[data-bolum-adi='${s5}']`)) === "Section 2", "adlar hazır gelir: Section 1, Section 2");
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
    await m.s.click(`[data-bolum-adi='${s4}']`);
    denetle(/Shelf by the door/.test(await metinOf(m.s, `[data-toplanacak='${s4}']`)), "raf notu ad olarak önerilir");
    await m.s.click("[data-ad-onerisi]");
    await guncel(m.s);
    denetle(/Shelf by the door: 5/.test((await satirRakamlari(m.s, "Bath Towel Grey"))?.bolumler ?? ""), "seçilen ad ürünün satırında");
    await m.s.fill(`[data-bolum-adi='${s5}']`, "Aisle");
    await m.s.keyboard.type(kodOf(1), { delay: 4 });
    await m.s.keyboard.press("Enter");
    await bekle(async () => /was not added to the name/.test(await metinOf(m.s, `[data-toplanacak='${s5}']`)), 15_000, "ad kutusunda okutma söylenmedi");
    denetle((await m.s.inputValue(`[data-bolum-adi='${s5}']`)) === "Aisle", "ad kutusunda okutulan kod ada girmez, yazılan kalır");
    await ekran(m.s, "1-okutma-ada-girmez-1280-acik-en");
    await m.s.fill(`[data-bolum-adi='${s5}']`, "");
    await m.s.waitForSelector("[data-ad-hatasi]", { timeout: SURE });
    denetle(await kapali(m.s, "[data-stogu-topla]"), "adsız bölümle toplanmaz");
    await m.s.fill(`[data-bolum-adi='${s5}']`, "Aisle 2");
    await guncel(m.s);
    denetle((await sql`SELECT 1 FROM magaza_depo_bolumleri WHERE branch_id = ${SUBE}`).length === 0 && (await sql`SELECT 1 FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE} AND durum IN ('kasada', 'onaylandi')`).length === 0, "önizleme hiçbir şey yazmadı");
    for (const w of [390, 320]) {
      const t = await oturumlu(v.mudur, telefon(w));
      await listeyiAc(t.s);
      await duzen(t.s, `Sayım listesi ${w} px`, "main");
      await ac(t.s, TOPLA);
      await duzen(t.s, `Önizleme ${w} px`, "main");
      await ekran(t.s, `1-onizleme-${w}-acik-en`);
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
    denetle((await m.s.isChecked(`[data-toplanacak-isareti='${s6}']`)) && (await m.s.inputValue(`[data-bolum-adi='${s6}']`)) === "Section 3", "üçüncü sayım işaretli gelir: Section 3");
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
    denetle((await m.s.inputValue(`[data-bolum-adi='${s6}']`)) === "Section 3" && !(await m.s.evaluate((x) => !!document.querySelector(x), `[data-toplanacak-isareti='${toplam}']`)), "önceki toplamanın seçimleri gelir, toplamanın kendisi seçilmez");
    await git(m.s, BOLUMLER);
    await bekle(async () => (await metinOf(m.s, "main")).includes("Section 3"), SURE, "bölümler sayfası gelmedi");
    denetle(/Section 1[^]*Section 2[^]*Section 3/.test(await metinOf(m.s, "main")), "bölümler sayfasında üç bölüm");
    await sql`UPDATE magaza_depo_bolumleri SET ad = 'Window' WHERE branch_id = ${SUBE} AND ad = 'Section 1'`;
    await ac(m.s, TOPLA);
    denetle((await m.s.inputValue(`[data-bolum-adi='${s4}']`)) === "Window", "sonradan değişen ad toplama ekranında da yenidir");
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
    // Adlarla toplanıp iptal edilen toplama: adlar geri gelir, ikinci bölüm takımı açılmaz
    await m.s.fill(`[data-bolum-adi='${d1}']`, "Front rack");
    await m.s.fill(`[data-bolum-adi='${d2}']`, "Back rack");
    await guncel(m.s);
    await m.s.click("[data-stogu-topla]");
    await m.s.waitForURL(/\/sayim\/\d+$/, { timeout: SURE });
    const iptal = belgeNo(m.s);
    await b.belgeyiIptalEt(v.mudur, iptal, "Section names are wrong", db);
    await ac(m.s, `${TOPLA}?yer=${v.depo}`);
    await m.s.waitForSelector(`[data-toplanacak='${d1}']`, { timeout: SURE });
    denetle((await m.s.inputValue(`[data-bolum-adi='${d1}']`)) === "Front rack" && (await m.s.inputValue(`[data-bolum-adi='${d2}']`)) === "Back rack", "iptal edilen toplamanın adları geri gelir");
    denetle(new RegExp(`come from total #${iptal}`).test(await metinOf(m.s, "main")), "adların nereden geldiği yazar");
    await ekran(m.s, "4-iptalden-sonra-1280-acik-en");
    await m.s.click("[data-stogu-topla]");
    await m.s.waitForURL(/\/sayim\/\d+$/, { timeout: SURE });
    const depoToplami = belgeNo(m.s);
    denetle((await sql`SELECT 1 FROM magaza_depo_bolumleri WHERE depo_id = ${v.depo}`).length === 2, "ikinci bölüm takımı açılmadı");
    await kasa.sonuc(depoToplami);
    denetle((await kasa.uygula(depoToplami)) === "uygulandi" && kasa.stok(v.depo, havlu) === 30 && kasa.stok(null, havlu) === 7, "depo 30, mağaza yine 7");

    console.log("5. Türkçe mağaza, 320 px, koyu");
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
    denetle((await t.s.inputValue(`[data-bolum-adi='${t1}']`)) === (await t.s.inputValue(`[data-bolum-adi='${t2}']`)), "iki sayım aynı bölümün adını alır");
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
