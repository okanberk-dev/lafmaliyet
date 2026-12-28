/**
import { yalnizBuAdres } from "../src/server/db/adres";
 * Önceki sayımları toplamanın gerçek tarayıcı denemesi (docs/MAGAZA-STOK.md §16 › Önceki sayımları toplama). Kasa zamanlı benzetimle
import { yalnizBuAdres } from "../src/server/db/adres";
 * öykünülür (tests/helpers/zamanli-kasa.ts); eski sayımlar veri katmanıyla, geçmiş saatlerle açılıp kasada uygulanır.
import { yalnizBuAdres } from "../src/server/db/adres";
 *
import { yalnizBuAdres } from "../src/server/db/adres";
 * 1. İngilizce mağaza (İç depolar açık), yetkili (1280 px): iki uygulanmış, bir onay bekleyen tam sayım. Listedeki "Add up counts" ile
import { yalnizBuAdres } from "../src/server/db/adres";
 *    açılır; adlar hazır gelir, kayıtlı raf notu önerilir, havlunun iki bölümü ve toplamı yazar. Önizleme hiçbir şey yazmaz.
import { yalnizBuAdres } from "../src/server/db/adres";
 * 2. Onay bekleyen sayım düğmeyi kapatır; bağlantısıyla gidilir, "Keep" ile onaylanır, kasa uygulayınca işaretli gelir.
import { yalnizBuAdres } from "../src/server/db/adres";
 * 3. Tek basışla toplanır (iki kez basılsa da tek belge); kasanın yanıtıyla onay kendiliğinden geçer, kasa uygular. Eski belgeler,
import { yalnizBuAdres } from "../src/server/db/adres";
 *    satırları ve okutmaları bayt bayt aynıdır. Aynı sayımlar ikinci kez yazılmaz. Bölümün adı sonra değişir.
import { yalnizBuAdres } from "../src/server/db/adres";
 * 4. Depo ayrı toplanır, Mağaza'nın stoğu değişmez.
import { yalnizBuAdres } from "../src/server/db/adres";
 * 5. Türkçe mağaza (koyu, 320 px): aynı yer iki kez sayılmış; soru yanıtlanmadan düğme açılmaz. Toplayanın yetkisi arada alınınca
import { yalnizBuAdres } from "../src/server/db/adres";
 *    belge nedenini yazar, başka yetkili "Onayla" der. Personel ekrana giremez.
import { yalnizBuAdres } from "../src/server/db/adres";
 * İptal edilen toplamanın adları geri gelir. Ad kutusunda okutulan kod ada girmez. Sunucu canlıdaki gibi UTC'de çalışır, sayımların saati
import { yalnizBuAdres } from "../src/server/db/adres";
 * mağazanınkidir.
import { yalnizBuAdres } from "../src/server/db/adres";
 * Her ekranda yatay taşma yok, düğmeler en az 44 px; İngilizce mağazada Türkçe harf yok.
import { yalnizBuAdres } from "../src/server/db/adres";
 *
import { yalnizBuAdres } from "../src/server/db/adres";
 *   E2E_DATABASE_URL=postgres://localhost/lm_topla_e2e npx tsx scripts/magaza-sayim-topla-e2e.ts
import { yalnizBuAdres } from "../src/server/db/adres";
 *
import { yalnizBuAdres } from "../src/server/db/adres";
 * Seçenekler (ortam): E2E_PORT (3937), E2E_EKRAN (ekran görüntülerinin klasörü; verilmezse alınmaz), E2E_GELISTIRME=1 (derleme yerine
import { yalnizBuAdres } from "../src/server/db/adres";
 * `next dev`), Playwright projede yoksa NODE_PATH'ten alınır.
import { yalnizBuAdres } from "../src/server/db/adres";
 */
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
import { spawn, type ChildProcess } from "node:child_process";
import { yalnizBuAdres } from "../src/server/db/adres";
import { randomBytes, randomUUID } from "node:crypto";
import { yalnizBuAdres } from "../src/server/db/adres";
import { mkdirSync } from "node:fs";
import { yalnizBuAdres } from "../src/server/db/adres";
import { createRequire } from "node:module";
import { yalnizBuAdres } from "../src/server/db/adres";
import { join } from "node:path";
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
import postgres from "postgres";
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
import { isLocalDbUrl } from "./test-db";
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
const root = process.cwd();
import { yalnizBuAdres } from "../src/server/db/adres";
const yukle = createRequire(join(root, "package.json"));
import { yalnizBuAdres } from "../src/server/db/adres";
const DB_URL = process.env.E2E_DATABASE_URL?.trim() ?? "";
import { yalnizBuAdres } from "../src/server/db/adres";
const PORT = Number(process.env.E2E_PORT ?? 3937);
import { yalnizBuAdres } from "../src/server/db/adres";
const BASE = `http://localhost:${PORT}`;
import { yalnizBuAdres } from "../src/server/db/adres";
const EKRAN = process.env.E2E_EKRAN?.trim() || null;
import { yalnizBuAdres } from "../src/server/db/adres";
const GELISTIRME = process.env.E2E_GELISTIRME === "1";
import { yalnizBuAdres } from "../src/server/db/adres";
/** Geliştirmede sayfa ilk açılışta derlenir */
import { yalnizBuAdres } from "../src/server/db/adres";
const SURE = GELISTIRME ? 180_000 : 20_000;
import { yalnizBuAdres } from "../src/server/db/adres";
const SUBE = "e2e-topla";
import { yalnizBuAdres } from "../src/server/db/adres";
const SUBE_TR = "e2e-topla-tr";
import { yalnizBuAdres } from "../src/server/db/adres";
const EPOSTALAR = ["e2e-topla-mudur@ornek.test", "e2e-topla-tr1@ornek.test", "e2e-topla-tr2@ornek.test", "e2e-topla-p@ornek.test"];
import { yalnizBuAdres } from "../src/server/db/adres";
const SAYIM = "/panel/magaza/sayim";
import { yalnizBuAdres } from "../src/server/db/adres";
const TOPLA = `${SAYIM}/topla`;
import { yalnizBuAdres } from "../src/server/db/adres";
const BOLUMLER = "/panel/magaza/bolumler";
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
interface Oge {
import { yalnizBuAdres } from "../src/server/db/adres";
  boundingBox(): Promise<{ width: number; height: number } | null>;
import { yalnizBuAdres } from "../src/server/db/adres";
  isVisible(): Promise<boolean>;
import { yalnizBuAdres } from "../src/server/db/adres";
  evaluate<T>(f: (e: Element) => T): Promise<T>;
import { yalnizBuAdres } from "../src/server/db/adres";
}
import { yalnizBuAdres } from "../src/server/db/adres";
interface Sayfa {
import { yalnizBuAdres } from "../src/server/db/adres";
  goto(url: string, o?: Record<string, unknown>): Promise<unknown>;
import { yalnizBuAdres } from "../src/server/db/adres";
  url(): string;
import { yalnizBuAdres } from "../src/server/db/adres";
  evaluate<T, A = undefined>(f: (a: A) => T | Promise<T>, a?: A): Promise<T>;
import { yalnizBuAdres } from "../src/server/db/adres";
  waitForURL(re: RegExp, o?: Record<string, unknown>): Promise<void>;
import { yalnizBuAdres } from "../src/server/db/adres";
  waitForSelector(s: string, o?: Record<string, unknown>): Promise<unknown>;
import { yalnizBuAdres } from "../src/server/db/adres";
  click(s: string, o?: Record<string, unknown>): Promise<void>;
import { yalnizBuAdres } from "../src/server/db/adres";
  fill(s: string, v: string): Promise<void>;
import { yalnizBuAdres } from "../src/server/db/adres";
  inputValue(s: string): Promise<string>;
import { yalnizBuAdres } from "../src/server/db/adres";
  isChecked(s: string): Promise<boolean>;
import { yalnizBuAdres } from "../src/server/db/adres";
  keyboard: { type(t: string, o?: { delay?: number }): Promise<void>; press(k: string): Promise<void> };
import { yalnizBuAdres } from "../src/server/db/adres";
  setViewportSize(o: { width: number; height: number }): Promise<void>;
import { yalnizBuAdres } from "../src/server/db/adres";
  screenshot(o: Record<string, unknown>): Promise<unknown>;
import { yalnizBuAdres } from "../src/server/db/adres";
  addInitScript(betik: string): Promise<void>;
import { yalnizBuAdres } from "../src/server/db/adres";
  setDefaultTimeout(ms: number): void;
import { yalnizBuAdres } from "../src/server/db/adres";
  on(olay: "pageerror", f: (e: Error) => void): void;
import { yalnizBuAdres } from "../src/server/db/adres";
  on(olay: "console", f: (k: { text(): string }) => void): void;
import { yalnizBuAdres } from "../src/server/db/adres";
  $$(s: string): Promise<Oge[]>;
import { yalnizBuAdres } from "../src/server/db/adres";
}
import { yalnizBuAdres } from "../src/server/db/adres";
interface Baglam {
import { yalnizBuAdres } from "../src/server/db/adres";
  newPage(): Promise<Sayfa>;
import { yalnizBuAdres } from "../src/server/db/adres";
  addCookies(c: Record<string, unknown>[]): Promise<void>;
import { yalnizBuAdres } from "../src/server/db/adres";
  close(): Promise<void>;
import { yalnizBuAdres } from "../src/server/db/adres";
}
import { yalnizBuAdres } from "../src/server/db/adres";
interface Tarayici {
import { yalnizBuAdres } from "../src/server/db/adres";
  newContext(o?: Record<string, unknown>): Promise<Baglam>;
import { yalnizBuAdres } from "../src/server/db/adres";
  close(): Promise<void>;
import { yalnizBuAdres } from "../src/server/db/adres";
  version(): string;
import { yalnizBuAdres } from "../src/server/db/adres";
}
import { yalnizBuAdres } from "../src/server/db/adres";
interface Kisi {
import { yalnizBuAdres } from "../src/server/db/adres";
  id: number;
import { yalnizBuAdres } from "../src/server/db/adres";
  name: string;
import { yalnizBuAdres } from "../src/server/db/adres";
  role: "manager" | "staff";
import { yalnizBuAdres } from "../src/server/db/adres";
  branchId: string;
import { yalnizBuAdres } from "../src/server/db/adres";
  sv: number;
import { yalnizBuAdres } from "../src/server/db/adres";
}
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
const hatalar: string[] = [];
import { yalnizBuAdres } from "../src/server/db/adres";
function denetle(kosul: unknown, metin: string): void {
import { yalnizBuAdres } from "../src/server/db/adres";
  console.log(`  ${kosul ? "✓" : "✗"} ${metin}`);
import { yalnizBuAdres } from "../src/server/db/adres";
  if (!kosul) hatalar.push(metin);
import { yalnizBuAdres } from "../src/server/db/adres";
}
import { yalnizBuAdres } from "../src/server/db/adres";
function ean13(govde12: string): string {
import { yalnizBuAdres } from "../src/server/db/adres";
  let t = 0;
import { yalnizBuAdres } from "../src/server/db/adres";
  for (let i = 0; i < 12; i++) t += Number(govde12[i]) * (i % 2 ? 3 : 1);
import { yalnizBuAdres } from "../src/server/db/adres";
  return govde12 + String((10 - (t % 10)) % 10);
import { yalnizBuAdres } from "../src/server/db/adres";
}
import { yalnizBuAdres } from "../src/server/db/adres";
const kodOf = (i: number) => ean13(`628${String(800 + i).padStart(9, "0")}`);
import { yalnizBuAdres } from "../src/server/db/adres";
const EN_URUNLER = ["Bath Towel Grey", "Glass Jar", "Table Runner Linen", "Candle Amber", "Cushion Cover Sand"];
import { yalnizBuAdres } from "../src/server/db/adres";
const TR_URUNLER = Array.from({ length: 14 }, (_, i) => `Nevresim takımı çift kişilik ${["bej", "gri", "mavi", "yeşil", "pudra", "beyaz", "lacivert"][i % 7]} ${i < 7 ? "saten" : "ranforce"}`);
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
async function bekle(kosul: () => Promise<boolean>, ms: number, ad: string): Promise<void> {
import { yalnizBuAdres } from "../src/server/db/adres";
  const son = Date.now() + ms;
import { yalnizBuAdres } from "../src/server/db/adres";
  while (Date.now() < son) {
import { yalnizBuAdres } from "../src/server/db/adres";
    if (await kosul().catch(() => false)) return;
import { yalnizBuAdres } from "../src/server/db/adres";
    await new Promise((r) => setTimeout(r, 150));
import { yalnizBuAdres } from "../src/server/db/adres";
  }
import { yalnizBuAdres } from "../src/server/db/adres";
  throw new Error(`Beklenen olmadı: ${ad}`);
import { yalnizBuAdres } from "../src/server/db/adres";
}
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
async function hazirla(sql: postgres.Sql) {
import { yalnizBuAdres } from "../src/server/db/adres";
  for (const sube of [SUBE, SUBE_TR]) {
import { yalnizBuAdres } from "../src/server/db/adres";
    const belgeler = sql`SELECT id FROM magaza_stok_belgeleri WHERE branch_id = ${sube}`;
import { yalnizBuAdres } from "../src/server/db/adres";
    await sql`DELETE FROM magaza_stok_bolum_hareketleri WHERE branch_id = ${sube}`;
import { yalnizBuAdres } from "../src/server/db/adres";
    await sql`DELETE FROM magaza_stok_cihazlari WHERE belge_id IN (${belgeler})`;
import { yalnizBuAdres } from "../src/server/db/adres";
    await sql`DELETE FROM magaza_stok_belge_satirlari WHERE belge_id IN (${belgeler})`;
import { yalnizBuAdres } from "../src/server/db/adres";
    await sql`DELETE FROM magaza_stok_okutmalari WHERE belge_id IN (${belgeler})`;
import { yalnizBuAdres } from "../src/server/db/adres";
    await sql`DELETE FROM magaza_stok_raf_kayitlari WHERE branch_id = ${sube}`;
import { yalnizBuAdres } from "../src/server/db/adres";
    await sql`DELETE FROM magaza_stok_belgeleri WHERE branch_id = ${sube}`;
import { yalnizBuAdres } from "../src/server/db/adres";
    await sql`DELETE FROM magaza_depo_bolumleri WHERE branch_id = ${sube}`;
import { yalnizBuAdres } from "../src/server/db/adres";
    await sql`DELETE FROM magaza_stok_ozetleri WHERE branch_id = ${sube}`;
import { yalnizBuAdres } from "../src/server/db/adres";
    await sql`DELETE FROM perakende_urunler WHERE branch_id = ${sube}`;
import { yalnizBuAdres } from "../src/server/db/adres";
    await sql`DELETE FROM magaza_depolari WHERE branch_id = ${sube}`;
import { yalnizBuAdres } from "../src/server/db/adres";
  }
import { yalnizBuAdres } from "../src/server/db/adres";
  await sql`DELETE FROM users WHERE email IN ${sql(EPOSTALAR)}`;
import { yalnizBuAdres } from "../src/server/db/adres";
  const kisi = async (name: string, email: string, role: Kisi["role"], branchId: string): Promise<Kisi> => {
import { yalnizBuAdres } from "../src/server/db/adres";
    const [r] = await sql<{ id: number; session_version: number }[]>`INSERT INTO users (name, email, role, branch_id, password_hash) VALUES (${name}, ${email}, ${role}, ${branchId}, 'x') RETURNING id, session_version`;
import { yalnizBuAdres } from "../src/server/db/adres";
    return { id: r.id, name, role, branchId, sv: r.session_version };
import { yalnizBuAdres } from "../src/server/db/adres";
  };
import { yalnizBuAdres } from "../src/server/db/adres";
  for (const [id, ad, ulke, para, dil, sira, ozellikler] of [
import { yalnizBuAdres } from "../src/server/db/adres";
    [SUBE, "Karen counts E2E", "KE", "KES", "en", 61, ["barkod", "varyant", "stok", "malkabul", "sayim", "icdepo"]],
import { yalnizBuAdres } from "../src/server/db/adres";
    [SUBE_TR, "Sayım toplama E2E", "TR", "TRY", "tr", 62, ["barkod", "varyant", "stok", "malkabul", "sayim"]],
import { yalnizBuAdres } from "../src/server/db/adres";
  ] as const) {
import { yalnizBuAdres } from "../src/server/db/adres";
    await sql`DELETE FROM branches WHERE id = ${id}`;
import { yalnizBuAdres } from "../src/server/db/adres";
    await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order, country, currency, business_type, sector, locale, features)
import { yalnizBuAdres } from "../src/server/db/adres";
              VALUES (${id}, ${ad}, 'fiziksel', 'asilpos', true, ${sira}, ${ulke}, ${para}, 'perakende', 'ev_yasam', ${dil}, ${sql.array([...ozellikler])})`;
import { yalnizBuAdres } from "../src/server/db/adres";
    await sql`INSERT INTO integration_state (key, value) VALUES (${`pos_kasa_stok:${id}`}, ${sql.json({ seviye: 4, at: new Date().toISOString() })}) ON CONFLICT (key) DO UPDATE SET value = excluded.value`;
import { yalnizBuAdres } from "../src/server/db/adres";
  }
import { yalnizBuAdres } from "../src/server/db/adres";
  const urunler = async (sube: string, adlar: readonly string[]) => {
import { yalnizBuAdres } from "../src/server/db/adres";
    const l: number[] = [];
import { yalnizBuAdres } from "../src/server/db/adres";
    for (const [i, ad] of adlar.entries()) l.push((await sql<{ id: number }[]>`INSERT INTO perakende_urunler (branch_id, ad, barkod, kategori_yolu, satis_birimi, fiyat) VALUES (${sube}, ${ad}, ${kodOf(i)}, 'Bedroom', 'adet', ${100_000 + i}) RETURNING id`)[0].id);
import { yalnizBuAdres } from "../src/server/db/adres";
    return l;
import { yalnizBuAdres } from "../src/server/db/adres";
  };
import { yalnizBuAdres } from "../src/server/db/adres";
  return {
import { yalnizBuAdres } from "../src/server/db/adres";
    mudur: await kisi("Wanjiru", EPOSTALAR[0], "manager", SUBE),
import { yalnizBuAdres } from "../src/server/db/adres";
    tr1: await kisi("Deniz", EPOSTALAR[1], "manager", SUBE_TR),
import { yalnizBuAdres } from "../src/server/db/adres";
    tr2: await kisi("Selin", EPOSTALAR[2], "manager", SUBE_TR),
import { yalnizBuAdres } from "../src/server/db/adres";
    p: await kisi("Otieno", EPOSTALAR[3], "staff", SUBE),
import { yalnizBuAdres } from "../src/server/db/adres";
    urun: await urunler(SUBE, EN_URUNLER),
import { yalnizBuAdres } from "../src/server/db/adres";
    urunTr: await urunler(SUBE_TR, TR_URUNLER),
import { yalnizBuAdres } from "../src/server/db/adres";
    depo: (await sql<{ id: number }[]>`INSERT INTO magaza_depolari (branch_id, ad) VALUES (${SUBE}, 'Back room') RETURNING id`)[0].id,
import { yalnizBuAdres } from "../src/server/db/adres";
  };
import { yalnizBuAdres } from "../src/server/db/adres";
}
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
const telefon = (width: number, o: Record<string, unknown> = {}) => ({ viewport: { width, height: 760 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: "en-GB", ...o });
import { yalnizBuAdres } from "../src/server/db/adres";
const BILGISAYAR = { viewport: { width: 1280, height: 900 }, locale: "en-GB" };
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
const metinOf = (s: Sayfa, q: string) => s.evaluate((x) => document.querySelector(x)?.textContent ?? "", q);
import { yalnizBuAdres } from "../src/server/db/adres";
const varMi = (s: Sayfa, q: string) => s.evaluate((x) => !!document.querySelector(x), q);
import { yalnizBuAdres } from "../src/server/db/adres";
const ozellikOf = (s: Sayfa, q: string, ad: string) => s.evaluate(([x, a]) => document.querySelector(x)?.getAttribute(a) ?? null, [q, ad] as const);
import { yalnizBuAdres } from "../src/server/db/adres";
const kapali = (s: Sayfa, q: string) => s.evaluate((x) => (document.querySelector(x) as HTMLButtonElement | null)?.disabled ?? true, q);
import { yalnizBuAdres } from "../src/server/db/adres";
async function duzen(s: Sayfa, ad: string, alan: string, turkce = false): Promise<void> {
import { yalnizBuAdres } from "../src/server/db/adres";
  await new Promise((r) => setTimeout(r, 350));
import { yalnizBuAdres } from "../src/server/db/adres";
  const d = await s.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
import { yalnizBuAdres } from "../src/server/db/adres";
  denetle(d.sw <= d.cw, `${ad}: yatay taşma yok (${d.sw} / ${d.cw} px)`);
import { yalnizBuAdres } from "../src/server/db/adres";
  const kucuk: string[] = [];
import { yalnizBuAdres } from "../src/server/db/adres";
  for (const o of await s.$$(`${alan} button, ${alan} select, ${alan} summary, ${alan} a, ${alan} input:not([type=checkbox]):not([type=radio]), ${alan} label:has(input)`)) {
import { yalnizBuAdres } from "../src/server/db/adres";
    if (!(await o.isVisible())) continue;
import { yalnizBuAdres } from "../src/server/db/adres";
    const k = await o.boundingBox();
import { yalnizBuAdres } from "../src/server/db/adres";
    if (k && k.width > 0 && (k.height < 43.5 || k.width < 43.5)) kucuk.push(`${await o.evaluate((e) => e.getAttribute("aria-label") ?? e.textContent?.trim().slice(0, 24) ?? e.tagName)} ${Math.round(k.width)}x${Math.round(k.height)}`);
import { yalnizBuAdres } from "../src/server/db/adres";
  }
import { yalnizBuAdres } from "../src/server/db/adres";
  if (d.cw < 768) denetle(!kucuk.length, `${ad}: hedefler en az 44 px${kucuk.length ? ` (${kucuk.join(", ")})` : ""}`);
import { yalnizBuAdres } from "../src/server/db/adres";
  const metin = await metinOf(s, alan);
import { yalnizBuAdres } from "../src/server/db/adres";
  if (!turkce) denetle(metin.length > 0 && !/[çğışöüÇĞİŞÖÜ]/.test(metin), `${ad}: Türkçe harf yok`);
import { yalnizBuAdres } from "../src/server/db/adres";
}
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
function sunucuyuAc(env: Record<string, string>): ChildProcess {
import { yalnizBuAdres } from "../src/server/db/adres";
  const kip = GELISTIRME ? "development" : "production";
import { yalnizBuAdres } from "../src/server/db/adres";
  const p = spawn(process.execPath, [join(root, "node_modules/next/dist/bin/next"), GELISTIRME ? "dev" : "start", "-p", String(PORT)], { cwd: root, env: { ...process.env, ...env, NODE_ENV: kip, PORT: String(PORT) }, stdio: ["ignore", "pipe", "pipe"] });
import { yalnizBuAdres } from "../src/server/db/adres";
  p.stdout?.resume();
import { yalnizBuAdres } from "../src/server/db/adres";
  p.stderr?.on("data", (d: Buffer) => {
import { yalnizBuAdres } from "../src/server/db/adres";
    if (/error/i.test(d.toString())) process.stderr.write(`  [sunucu] ${d.toString().slice(0, 600)}`);
import { yalnizBuAdres } from "../src/server/db/adres";
  });
import { yalnizBuAdres } from "../src/server/db/adres";
  return p;
import { yalnizBuAdres } from "../src/server/db/adres";
}
import { yalnizBuAdres } from "../src/server/db/adres";
async function sunucuyuKapat(p: ChildProcess): Promise<void> {
import { yalnizBuAdres } from "../src/server/db/adres";
  if (p.exitCode !== null) return;
import { yalnizBuAdres } from "../src/server/db/adres";
  await new Promise<void>((r) => {
import { yalnizBuAdres } from "../src/server/db/adres";
    p.once("exit", () => r());
import { yalnizBuAdres } from "../src/server/db/adres";
    p.kill("SIGTERM");
import { yalnizBuAdres } from "../src/server/db/adres";
    setTimeout(() => p.kill("SIGKILL"), 5_000).unref();
import { yalnizBuAdres } from "../src/server/db/adres";
  });
import { yalnizBuAdres } from "../src/server/db/adres";
}
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
async function main() {
import { yalnizBuAdres } from "../src/server/db/adres";
  if (!isLocalDbUrl(DB_URL)) {
import { yalnizBuAdres } from "../src/server/db/adres";
    console.error("E2E_DATABASE_URL bu bilgisayardaki, göçleri uygulanmış bir Postgres olmalı: deneme şube, kişi ve ürün yazar.");
import { yalnizBuAdres } from "../src/server/db/adres";
    process.exit(2);
import { yalnizBuAdres } from "../src/server/db/adres";
  }
import { yalnizBuAdres } from "../src/server/db/adres";
  type Playwright = { chromium: { launch(o?: Record<string, unknown>): Promise<Tarayici> } };
import { yalnizBuAdres } from "../src/server/db/adres";
  let pw: Playwright | null = null;
import { yalnizBuAdres } from "../src/server/db/adres";
  for (const y of [yukle, ...(process.env.NODE_PATH ?? "").split(":").filter(Boolean).map((d) => createRequire(join(d, "x.js")))])
import { yalnizBuAdres } from "../src/server/db/adres";
    for (const ad of ["playwright", "playwright-core"]) {
import { yalnizBuAdres } from "../src/server/db/adres";
      try {
import { yalnizBuAdres } from "../src/server/db/adres";
        pw ??= y(ad) as Playwright;
import { yalnizBuAdres } from "../src/server/db/adres";
      } catch {
import { yalnizBuAdres } from "../src/server/db/adres";
        // sonraki
import { yalnizBuAdres } from "../src/server/db/adres";
      }
import { yalnizBuAdres } from "../src/server/db/adres";
    }
import { yalnizBuAdres } from "../src/server/db/adres";
  if (!pw) {
import { yalnizBuAdres } from "../src/server/db/adres";
    console.error("Playwright bulunamadı: NODE_PATH'e kurulu olduğu node_modules'ü verin.");
import { yalnizBuAdres } from "../src/server/db/adres";
    process.exit(2);
import { yalnizBuAdres } from "../src/server/db/adres";
  }
import { yalnizBuAdres } from "../src/server/db/adres";
  if (EKRAN) mkdirSync(EKRAN, { recursive: true });
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
  // Oturum imzası: sunucuyla aynı (rastgele, yazdırılmaz) anahtar
import { yalnizBuAdres } from "../src/server/db/adres";
  const AUTH_SECRET = randomBytes(36).toString("base64url");
import { yalnizBuAdres } from "../src/server/db/adres";
  Object.assign(process.env, { AUTH_SECRET, NODE_ENV: GELISTIRME ? "development" : "production", ...yalnizBuAdres(DB_URL) });
import { yalnizBuAdres } from "../src/server/db/adres";
  const req = createRequire(join(root, "scripts/x.js"));
import { yalnizBuAdres } from "../src/server/db/adres";
  const sOnly = req.resolve("server-only");
import { yalnizBuAdres } from "../src/server/db/adres";
  req.cache[sOnly] = { id: sOnly, filename: sOnly, loaded: true, exports: {} } as unknown as NodeJS.Module;
import { yalnizBuAdres } from "../src/server/db/adres";
  const session = (await import("../src/server/auth/session")) as typeof import("../src/server/auth/session");
import { yalnizBuAdres } from "../src/server/db/adres";
  const b = await import("../src/server/perakende/stok-belgesi");
import { yalnizBuAdres } from "../src/server/db/adres";
  const db = (await import("../src/server/db")).getDb();
import { yalnizBuAdres } from "../src/server/db/adres";
  const { bakilmisOnay } = await import("../tests/helpers/bakilmis-onay");
import { yalnizBuAdres } from "../src/server/db/adres";
  const { ZamanliKasa: Kasa } = await import("../tests/helpers/zamanli-kasa");
import { yalnizBuAdres } from "../src/server/db/adres";
  const kasaModulleri = { belge: b, kasa: await import("../src/server/perakende/stok-kasa"), cikti: await import("../src/server/perakende/stok-kasa-cikti") };
import { yalnizBuAdres } from "../src/server/db/adres";
  const sql = postgres(DB_URL, { max: 2, onnotice: () => {} });
import { yalnizBuAdres } from "../src/server/db/adres";
  let sunucu: ChildProcess | null = null;
import { yalnizBuAdres } from "../src/server/db/adres";
  const tarayici = await pw.chromium.launch().catch(() => pw!.chromium.launch({ channel: "chrome" }));
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
  const oturumlu = async (k: Kisi, o: Record<string, unknown>): Promise<{ s: Sayfa; baglam: Baglam }> => {
import { yalnizBuAdres } from "../src/server/db/adres";
    const baglam = await tarayici.newContext(o);
import { yalnizBuAdres } from "../src/server/db/adres";
    const guvenli = session.SESSION_COOKIE.startsWith("__Host-");
import { yalnizBuAdres } from "../src/server/db/adres";
    await baglam.addCookies([{ name: session.SESSION_COOKIE, value: await session.signSession({ sub: String(k.id), name: k.name, role: k.role, sv: k.sv }), url: guvenli ? BASE.replace(/^http:/, "https:") : BASE, httpOnly: true, secure: guvenli, sameSite: "Lax" }]);
import { yalnizBuAdres } from "../src/server/db/adres";
    const s = await baglam.newPage();
import { yalnizBuAdres } from "../src/server/db/adres";
    if (GELISTIRME) s.setDefaultTimeout(SURE);
import { yalnizBuAdres } from "../src/server/db/adres";
    await s.addInitScript("var __name = (f) => f;");
import { yalnizBuAdres } from "../src/server/db/adres";
    s.on("pageerror", (e) => hatalar.push(`sayfa hatası (${k.name}): ${e.message}`));
import { yalnizBuAdres } from "../src/server/db/adres";
    s.on("console", (x) => {
import { yalnizBuAdres } from "../src/server/db/adres";
      if (/hydrat/i.test(x.text()) && !/caret-color/.test(x.text())) hatalar.push(`sunucu ve tarayıcı ayrıştı, ${s.url()}: ${x.text().slice(0, 4000)}`);
import { yalnizBuAdres } from "../src/server/db/adres";
    });
import { yalnizBuAdres } from "../src/server/db/adres";
    return { s, baglam };
import { yalnizBuAdres } from "../src/server/db/adres";
  };
import { yalnizBuAdres } from "../src/server/db/adres";
  const ekran = async (s: Sayfa, ad: string, tam = true) => {
import { yalnizBuAdres } from "../src/server/db/adres";
    if (!EKRAN) return;
import { yalnizBuAdres } from "../src/server/db/adres";
    await s.evaluate(() => document.querySelectorAll<HTMLElement>("nextjs-portal").forEach((x) => (x.style.display = "none")));
import { yalnizBuAdres } from "../src/server/db/adres";
    await s.screenshot({ path: join(EKRAN, `${ad}.png`), fullPage: tam });
import { yalnizBuAdres } from "../src/server/db/adres";
  };
import { yalnizBuAdres } from "../src/server/db/adres";
  const git = (s: Sayfa, yol: string) => s.goto(`${BASE}${yol}`, { waitUntil: GELISTIRME ? "load" : "networkidle", timeout: SURE });
import { yalnizBuAdres } from "../src/server/db/adres";
  const ac = async (s: Sayfa, yol: string) => {
import { yalnizBuAdres } from "../src/server/db/adres";
    await git(s, yol);
import { yalnizBuAdres } from "../src/server/db/adres";
    await s.waitForSelector("[data-sayim-topla]", { timeout: SURE });
import { yalnizBuAdres } from "../src/server/db/adres";
  };
import { yalnizBuAdres } from "../src/server/db/adres";
  /** Sayım listesi satırlarıyla gelince: sayfa akıtılır, "yok" denetimi boş iskelete bakmasın */
import { yalnizBuAdres } from "../src/server/db/adres";
  const listeyiAc = async (s: Sayfa) => {
import { yalnizBuAdres } from "../src/server/db/adres";
    await git(s, SAYIM);
import { yalnizBuAdres } from "../src/server/db/adres";
    await s.waitForSelector("[data-sayim-listesi]", { timeout: SURE });
import { yalnizBuAdres } from "../src/server/db/adres";
  };
import { yalnizBuAdres } from "../src/server/db/adres";
  /** Önizleme ekrandaki seçimin olunca */
import { yalnizBuAdres } from "../src/server/db/adres";
  const guncel = (s: Sayfa) => s.waitForSelector("[data-sayim-topla][data-guncel]", { timeout: SURE });
import { yalnizBuAdres } from "../src/server/db/adres";
  const belgeOf = async (id: number) => (await sql<{ durum: string; onaylayan_id: number | null }[]>`SELECT durum, onaylayan_id FROM magaza_stok_belgeleri WHERE id = ${id}`)[0];
import { yalnizBuAdres } from "../src/server/db/adres";
  const belgeNo = (s: Sayfa) => Number(/\/(\d+)(\?|$)/.exec(s.url())![1]);
import { yalnizBuAdres } from "../src/server/db/adres";
  const satirRakamlari = (s: Sayfa, urun: string) =>
import { yalnizBuAdres } from "../src/server/db/adres";
    s.evaluate((ad) => {
import { yalnizBuAdres } from "../src/server/db/adres";
      const satir = [...document.querySelectorAll("[data-toplama-satiri]")].find((x) => x.textContent?.includes(ad));
import { yalnizBuAdres } from "../src/server/db/adres";
      return satir ? { bolumler: satir.querySelector("[data-satirin-bolumleri]")?.textContent ?? "", rakam: [...satir.querySelectorAll("[data-rakam]")].map((x) => x.textContent) } : null;
import { yalnizBuAdres } from "../src/server/db/adres";
    }, urun);
import { yalnizBuAdres } from "../src/server/db/adres";
  /** Belgelerin, satırlarının ve okutmalarının veritabanındaki tam yazımı */
import { yalnizBuAdres } from "../src/server/db/adres";
  const iz = async (belgeler: readonly number[]) =>
import { yalnizBuAdres } from "../src/server/db/adres";
    JSON.stringify([
import { yalnizBuAdres } from "../src/server/db/adres";
      await sql`SELECT t::text x FROM magaza_stok_belgeleri t WHERE id IN ${sql([...belgeler])} ORDER BY id`,
import { yalnizBuAdres } from "../src/server/db/adres";
      await sql`SELECT t::text x FROM magaza_stok_belge_satirlari t WHERE belge_id IN ${sql([...belgeler])} ORDER BY belge_id, urun_id`,
import { yalnizBuAdres } from "../src/server/db/adres";
      await sql`SELECT t::text x FROM magaza_stok_okutmalari t WHERE belge_id IN ${sql([...belgeler])} ORDER BY id`,
import { yalnizBuAdres } from "../src/server/db/adres";
    ]);
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
  /** `saat` saat önce okutulup bitirilen, kasanın uyguladığı (ya da onay bekleyen) tam sayım */
import { yalnizBuAdres } from "../src/server/db/adres";
  const eskiSayim = async (kim: Kisi, kasa: InstanceType<typeof Kasa>, l: readonly (readonly [urun: number | string, adet: number])[], saat: number, o: { depo?: number; raf?: string; bekler?: true } = {}) => {
import { yalnizBuAdres } from "../src/server/db/adres";
    const an = Date.now() - saat * 3_600_000;
import { yalnizBuAdres } from "../src/server/db/adres";
    const { id } = await b.belgeAc(kim, kim.branchId, { tur: "sayim", kapsam: "tam", ...(o.depo ? { depo: o.depo } : {}) }, db);
import { yalnizBuAdres } from "../src/server/db/adres";
    await sql`UPDATE magaza_stok_belgeleri SET acildi_at = ${new Date(an - 600_000)} WHERE id = ${id}`;
import { yalnizBuAdres } from "../src/server/db/adres";
    const olaylar = l.map(([u, adet]) => ({ id: randomUUID(), zaman: new Date(an).toISOString(), adet, ...(typeof u === "string" ? { barkod: u } : { urunId: u }), ...(o.raf ? { bolum: o.raf } : {}) }));
import { yalnizBuAdres } from "../src/server/db/adres";
    await b.okutmalariYaz(kim, id, { cihaz: "telefon-e2e-topla", gonderim: new Date().toISOString(), olaylar }, db);
import { yalnizBuAdres } from "../src/server/db/adres";
    const D = globalThis.Date;
import { yalnizBuAdres } from "../src/server/db/adres";
    const simdi = Date.now;
import { yalnizBuAdres } from "../src/server/db/adres";
    try {
import { yalnizBuAdres } from "../src/server/db/adres";
      // Sayım o gün bitmiştir: sunucunun saati kısa süre geçmişte
import { yalnizBuAdres } from "../src/server/db/adres";
      Date.now = () => an + 60_000;
import { yalnizBuAdres } from "../src/server/db/adres";
      globalThis.Date = class extends D {
import { yalnizBuAdres } from "../src/server/db/adres";
        constructor(...a: unknown[]) {
import { yalnizBuAdres } from "../src/server/db/adres";
          super(...((a.length ? a : [an + 60_000]) as [number]));
import { yalnizBuAdres } from "../src/server/db/adres";
        }
import { yalnizBuAdres } from "../src/server/db/adres";
      } as DateConstructor;
import { yalnizBuAdres } from "../src/server/db/adres";
      await b.sayimiBitir(kim, id, db);
import { yalnizBuAdres } from "../src/server/db/adres";
    } finally {
import { yalnizBuAdres } from "../src/server/db/adres";
      globalThis.Date = D;
import { yalnizBuAdres } from "../src/server/db/adres";
      Date.now = simdi;
import { yalnizBuAdres } from "../src/server/db/adres";
    }
import { yalnizBuAdres } from "../src/server/db/adres";
    await kasa.sonuc(id);
import { yalnizBuAdres } from "../src/server/db/adres";
    if (o.bekler) return id;
import { yalnizBuAdres } from "../src/server/db/adres";
    await b.sayimiOnayla(kim, id, await bakilmisOnay(b, kim, id, "degistirme", db), db);
import { yalnizBuAdres } from "../src/server/db/adres";
    if ((await kasa.uygula(id)) !== "uygulandi") throw new Error(`eski sayım #${id} uygulanmadı`);
import { yalnizBuAdres } from "../src/server/db/adres";
    return id;
import { yalnizBuAdres } from "../src/server/db/adres";
  };
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
  try {
import { yalnizBuAdres } from "../src/server/db/adres";
    const v = await hazirla(sql);
import { yalnizBuAdres } from "../src/server/db/adres";
    const [havlu, kavanoz, runner, mum, kirlent] = v.urun;
import { yalnizBuAdres } from "../src/server/db/adres";
    const kasa = new Kasa(db, SUBE, "KASA-e2e-topla", kasaModulleri);
import { yalnizBuAdres } from "../src/server/db/adres";
    const kasaTr = new Kasa(db, SUBE_TR, "KASA-e2e-topla-tr", kasaModulleri);
import { yalnizBuAdres } from "../src/server/db/adres";
    const once = (saat: number) => Date.now() - saat * 3_600_000;
import { yalnizBuAdres } from "../src/server/db/adres";
    const s4 = await eskiSayim(v.mudur, kasa, [[havlu, 5], [kavanoz, 6], [runner, 3], [ean13("628000099999"), 2]], 40, { raf: "Shelf by the door" });
import { yalnizBuAdres } from "../src/server/db/adres";
    kasa.oyna(null, kavanoz, once(35), -2);
import { yalnizBuAdres } from "../src/server/db/adres";
    kasa.oyna(null, runner, once(34), -1);
import { yalnizBuAdres } from "../src/server/db/adres";
    const s5 = await eskiSayim(v.mudur, kasa, [[havlu, 4], [kavanoz, 3], [mum, 2]], 30);
import { yalnizBuAdres } from "../src/server/db/adres";
    kasa.oyna(null, havlu, once(20), -1);
import { yalnizBuAdres } from "../src/server/db/adres";
    const d1 = await eskiSayim(v.mudur, kasa, [[havlu, 10]], 28, { depo: v.depo });
import { yalnizBuAdres } from "../src/server/db/adres";
    const d2 = await eskiSayim(v.mudur, kasa, [[havlu, 20], [kirlent, 7]], 26, { depo: v.depo });
import { yalnizBuAdres } from "../src/server/db/adres";
    const s6 = await eskiSayim(v.mudur, kasa, [[kirlent, 8], [mum, 1]], 3, { bekler: true });
import { yalnizBuAdres } from "../src/server/db/adres";
    await kasa.ozet();
import { yalnizBuAdres } from "../src/server/db/adres";
    // Türkçe mağaza: aynı yer iki kez sayılmış (ikincide bir ürün yok)
import { yalnizBuAdres } from "../src/server/db/adres";
    const t1 = await eskiSayim(v.tr1, kasaTr, v.urunTr.map((u) => [u, 4] as const), 50);
import { yalnizBuAdres } from "../src/server/db/adres";
    const t2 = await eskiSayim(v.tr1, kasaTr, v.urunTr.slice(1).map((u) => [u, 5] as const), 20);
import { yalnizBuAdres } from "../src/server/db/adres";
    await kasaTr.ozet();
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
    sunucu = sunucuyuAc({ ...yalnizBuAdres(DB_URL), AUTH_SECRET, ADMIN_2FA_OPTIONAL: "1", TZ: "UTC" });
import { yalnizBuAdres } from "../src/server/db/adres";
    await bekle(async () => (await fetch(`${BASE}/giris`, { redirect: "manual" })).status < 500, 240_000, "sunucu açılmadı");
import { yalnizBuAdres } from "../src/server/db/adres";
    console.log(`Sunucu ${BASE}${GELISTIRME ? " (next dev)" : ""}, Chromium ${tarayici.version()}`);
import { yalnizBuAdres } from "../src/server/db/adres";
    if (GELISTIRME) {
import { yalnizBuAdres } from "../src/server/db/adres";
      // Sayfalar baştan derlenir: denemenin süreleri derlemeyi beklemesin
import { yalnizBuAdres } from "../src/server/db/adres";
      const isin = await oturumlu(v.mudur, BILGISAYAR);
import { yalnizBuAdres } from "../src/server/db/adres";
      for (const yol of [SAYIM, TOPLA, `${SAYIM}/${s4}`, BOLUMLER]) await git(isin.s, yol);
import { yalnizBuAdres } from "../src/server/db/adres";
      await isin.baglam.close();
import { yalnizBuAdres } from "../src/server/db/adres";
    }
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
    console.log("1. Aç ve önizle (yetkili, 1280, 390 ve 320 px)");
import { yalnizBuAdres } from "../src/server/db/adres";
    const m = await oturumlu(v.mudur, BILGISAYAR);
import { yalnizBuAdres } from "../src/server/db/adres";
    await listeyiAc(m.s);
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.click("[data-sayimlari-topla]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.waitForSelector("[data-sayim-topla]", { timeout: SURE });
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await m.s.inputValue(`[data-bolum-adi='${s4}']`)) === "Section 1" && (await m.s.inputValue(`[data-bolum-adi='${s5}']`)) === "Section 2", "adlar hazır gelir: Section 1, Section 2");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(!(await varMi(m.s, `[data-toplanacak-isareti='${s6}']`)) && /Waiting for approval/.test(await metinOf(m.s, `[data-toplanacak='${s6}']`)), "onay bekleyen sayım seçilmez, nedeni yazar");
import { yalnizBuAdres } from "../src/server/db/adres";
    const saatOf = async (id: number, dil: string, timeZone: string) => {
import { yalnizBuAdres } from "../src/server/db/adres";
      const [r] = await sql<{ an: Date }[]>`SELECT coalesce((SELECT min(zaman) FROM magaza_stok_okutmalari WHERE belge_id = ${id}), acildi_at) an FROM magaza_stok_belgeleri WHERE id = ${id}`;
import { yalnizBuAdres } from "../src/server/db/adres";
      return r.an.toLocaleString(dil, { hour: "2-digit", minute: "2-digit", timeZone });
import { yalnizBuAdres } from "../src/server/db/adres";
    };
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await metinOf(m.s, `[data-toplanacak='${s4}']`)).includes(await saatOf(s4, "en-GB", "Africa/Nairobi")), `sayımın saati mağazanın saatidir: ${await saatOf(s4, "en-GB", "Africa/Nairobi")}`);
import { yalnizBuAdres } from "../src/server/db/adres";
    const satir = await satirRakamlari(m.s, "Bath Towel Grey");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(satir?.bolumler === "Section 1: 5 · Section 2: 4" && JSON.stringify(satir.rakam) === JSON.stringify(["−1", "8", "3", "+5"]), `havlu: 5 ve 4, sonra 1 satıldı: 8 (${JSON.stringify(satir)})`);
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(/at least 7, at most 9/.test(await metinOf(m.s, "[data-suphe='cok']")), "arada satılan ve iki bölümde sayılan ürün en az ve en çoğuyla yazar");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(/Unknown barcode/.test(await metinOf(m.s, "[data-toplanmayan-neden]")), "tanınmayan barkod nedeniyle listelenir");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(await kapali(m.s, "[data-stogu-topla]"), "bitmemiş sayım varken düğme kapalı");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(new RegExp(`Count #${s6} is waiting for approval.*“Keep”`).test(await metinOf(m.s, "[data-toplama-engeli]")), "ne yapılacağı yazar");
import { yalnizBuAdres } from "../src/server/db/adres";
    await duzen(m.s, "Önizleme 1280 px", "main");
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(m.s, "1-onizleme-1280-acik-en");
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.click(`[data-bolum-adi='${s4}']`);
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(/Shelf by the door/.test(await metinOf(m.s, `[data-toplanacak='${s4}']`)), "raf notu ad olarak önerilir");
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.click("[data-ad-onerisi]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await guncel(m.s);
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(/Shelf by the door: 5/.test((await satirRakamlari(m.s, "Bath Towel Grey"))?.bolumler ?? ""), "seçilen ad ürünün satırında");
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.fill(`[data-bolum-adi='${s5}']`, "Aisle");
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.keyboard.type(kodOf(1), { delay: 4 });
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.keyboard.press("Enter");
import { yalnizBuAdres } from "../src/server/db/adres";
    await bekle(async () => /was not added to the name/.test(await metinOf(m.s, `[data-toplanacak='${s5}']`)), 15_000, "ad kutusunda okutma söylenmedi");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await m.s.inputValue(`[data-bolum-adi='${s5}']`)) === "Aisle", "ad kutusunda okutulan kod ada girmez, yazılan kalır");
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(m.s, "1-okutma-ada-girmez-1280-acik-en");
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.fill(`[data-bolum-adi='${s5}']`, "");
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.waitForSelector("[data-ad-hatasi]", { timeout: SURE });
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(await kapali(m.s, "[data-stogu-topla]"), "adsız bölümle toplanmaz");
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.fill(`[data-bolum-adi='${s5}']`, "Aisle 2");
import { yalnizBuAdres } from "../src/server/db/adres";
    await guncel(m.s);
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await sql`SELECT 1 FROM magaza_depo_bolumleri WHERE branch_id = ${SUBE}`).length === 0 && (await sql`SELECT 1 FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE} AND durum IN ('kasada', 'onaylandi')`).length === 0, "önizleme hiçbir şey yazmadı");
import { yalnizBuAdres } from "../src/server/db/adres";
    for (const w of [390, 320]) {
import { yalnizBuAdres } from "../src/server/db/adres";
      const t = await oturumlu(v.mudur, telefon(w));
import { yalnizBuAdres } from "../src/server/db/adres";
      await listeyiAc(t.s);
import { yalnizBuAdres } from "../src/server/db/adres";
      await duzen(t.s, `Sayım listesi ${w} px`, "main");
import { yalnizBuAdres } from "../src/server/db/adres";
      await ac(t.s, TOPLA);
import { yalnizBuAdres } from "../src/server/db/adres";
      await duzen(t.s, `Önizleme ${w} px`, "main");
import { yalnizBuAdres } from "../src/server/db/adres";
      await ekran(t.s, `1-onizleme-${w}-acik-en`);
import { yalnizBuAdres } from "../src/server/db/adres";
      await t.baglam.close();
import { yalnizBuAdres } from "../src/server/db/adres";
    }
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
    console.log("2. Onay bekleyen sayım önce onaylanır");
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.click(`[data-toplama-engeli] a[href='${SAYIM}/${s6}']`);
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.waitForSelector("[data-onay-paneli]", { timeout: SURE });
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.click("[data-karar='degistirme']");
import { yalnizBuAdres } from "../src/server/db/adres";
    for (const o of await m.s.$$("[data-onay-paneli] input[type=checkbox]")) await o.evaluate((e) => (e as HTMLInputElement).click());
import { yalnizBuAdres } from "../src/server/db/adres";
    await bekle(async () => !(await kapali(m.s, "[data-onayla]")), 20_000, "onay düğmesi açılmadı");
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.click("[data-onayla]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.click("[data-onay-onay]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await bekle(async () => (await belgeOf(s6)).durum === "onaylandi", 20_000, "#6 onaylanmadı");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await kasa.uygula(s6)) === "uygulandi", "kasa #6'yı uyguladı");
import { yalnizBuAdres } from "../src/server/db/adres";
    await kasa.ozet();
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
    console.log("3. Topla");
import { yalnizBuAdres } from "../src/server/db/adres";
    const oncekiler = [s4, s5, s6];
import { yalnizBuAdres } from "../src/server/db/adres";
    const izi = await iz(oncekiler);
import { yalnizBuAdres } from "../src/server/db/adres";
    await ac(m.s, TOPLA);
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await m.s.isChecked(`[data-toplanacak-isareti='${s6}']`)) && (await m.s.inputValue(`[data-bolum-adi='${s6}']`)) === "Section 3", "üçüncü sayım işaretli gelir: Section 3");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(!(await kapali(m.s, "[data-stogu-topla]")), "düğme açıldı");
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(m.s, "3-toplanacak-1280-acik-en");
import { yalnizBuAdres } from "../src/server/db/adres";
    // Aynı anda iki basış
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.evaluate(() => {
import { yalnizBuAdres } from "../src/server/db/adres";
      const d = document.querySelector<HTMLButtonElement>("[data-stogu-topla]")!;
import { yalnizBuAdres } from "../src/server/db/adres";
      d.click();
import { yalnizBuAdres } from "../src/server/db/adres";
      d.click();
import { yalnizBuAdres } from "../src/server/db/adres";
    });
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.waitForURL(/\/sayim\/\d+$/, { timeout: SURE });
import { yalnizBuAdres } from "../src/server/db/adres";
    const toplam = belgeNo(m.s);
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.waitForSelector("[data-toplama-belgesi='kasada']", { timeout: SURE });
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await sql`SELECT 1 FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE} AND durum = 'kasada'`).length === 1, "iki basışta tek belge");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(/20 minutes/.test(await metinOf(m.s, "[data-toplama-belgesi]")), "ne kadar süreceği yazar");
import { yalnizBuAdres } from "../src/server/db/adres";
    await duzen(m.s, "Toplama kasaya giderken 1280 px", "main");
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(m.s, "3-kasada-1280-acik-en");
import { yalnizBuAdres } from "../src/server/db/adres";
    await kasa.sonuc(toplam);
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await belgeOf(toplam)).durum === "onaylandi" && (await belgeOf(toplam)).onaylayan_id === v.mudur.id, "kasanın yanıtıyla önizlemedeki onay geçti");
import { yalnizBuAdres } from "../src/server/db/adres";
    // Kasa uygularken bir havlu daha satıldı: bir kez düşer
import { yalnizBuAdres } from "../src/server/db/adres";
    kasa.oyna(null, havlu, Date.now(), -1);
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await kasa.uygula(toplam)) === "uygulandi", "kasa toplamayı kabul etti");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(kasa.stok(null, havlu) === 7, `havlu 5 + 4 − 2 satış = 7 (${kasa.stok(null, havlu)})`);
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await iz(oncekiler)) === izi, "eski sayımlar, satırları ve okutmaları bayt bayt aynı");
import { yalnizBuAdres } from "../src/server/db/adres";
    await kasa.ozet();
import { yalnizBuAdres } from "../src/server/db/adres";
    for (const [w, tema] of [[1280, "light"], [390, "dark"], [320, "light"]] as const) {
import { yalnizBuAdres } from "../src/server/db/adres";
      const t = await oturumlu(v.mudur, w === 1280 ? BILGISAYAR : telefon(w, { colorScheme: tema }));
import { yalnizBuAdres } from "../src/server/db/adres";
      await git(t.s, `${SAYIM}/${toplam}`);
import { yalnizBuAdres } from "../src/server/db/adres";
      await t.s.waitForSelector("[data-toplama-belgesi='uygulandi']", { timeout: SURE });
import { yalnizBuAdres } from "../src/server/db/adres";
      const l = await metinOf(t.s, "main");
import { yalnizBuAdres } from "../src/server/db/adres";
      denetle(/In sections/.test(l) && /Section 1: 5 · Section 2: 4/.test(l) && !/Reopen count/.test(l), `belge ${w} px: bölümler ve toplam yazar, saymaya devam yok`);
import { yalnizBuAdres } from "../src/server/db/adres";
      await duzen(t.s, `Toplama belgesi ${w} px`, "main");
import { yalnizBuAdres } from "../src/server/db/adres";
      await ekran(t.s, `3-belge-${w}-${tema === "dark" ? "koyu" : "acik"}-en`);
import { yalnizBuAdres } from "../src/server/db/adres";
      await t.baglam.close();
import { yalnizBuAdres } from "../src/server/db/adres";
    }
import { yalnizBuAdres } from "../src/server/db/adres";
    await ac(m.s, TOPLA);
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await kapali(m.s, "[data-stogu-topla]")) && /already added up/.test(await metinOf(m.s, "[data-toplama-eksigi]")), "aynı sayımlar ikinci kez yazılmaz");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await m.s.inputValue(`[data-bolum-adi='${s6}']`)) === "Section 3" && !(await m.s.evaluate((x) => !!document.querySelector(x), `[data-toplanacak-isareti='${toplam}']`)), "önceki toplamanın seçimleri gelir, toplamanın kendisi seçilmez");
import { yalnizBuAdres } from "../src/server/db/adres";
    await git(m.s, BOLUMLER);
import { yalnizBuAdres } from "../src/server/db/adres";
    await bekle(async () => (await metinOf(m.s, "main")).includes("Section 3"), SURE, "bölümler sayfası gelmedi");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(/Section 1[^]*Section 2[^]*Section 3/.test(await metinOf(m.s, "main")), "bölümler sayfasında üç bölüm");
import { yalnizBuAdres } from "../src/server/db/adres";
    await sql`UPDATE magaza_depo_bolumleri SET ad = 'Window' WHERE branch_id = ${SUBE} AND ad = 'Section 1'`;
import { yalnizBuAdres } from "../src/server/db/adres";
    await ac(m.s, TOPLA);
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await m.s.inputValue(`[data-bolum-adi='${s4}']`)) === "Window", "sonradan değişen ad toplama ekranında da yenidir");
import { yalnizBuAdres } from "../src/server/db/adres";
    await listeyiAc(m.s);
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(new RegExp(`Total of earlier counts: #${s4}, #${s5}, #${s6}`).test(await metinOf(m.s, "main")), "listede toplama ve sayımları yazar");
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(m.s, "3-liste-1280-acik-en");
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
    console.log("4. Depo ayrı toplanır");
import { yalnizBuAdres } from "../src/server/db/adres";
    await ac(m.s, TOPLA);
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await m.s.$$("[data-toplama-yerleri] a")).length === 2, "iki yer ayrı ayrı seçilir");
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.click("[data-toplama-yerleri] a:not([aria-current])");
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.waitForSelector(`[data-toplanacak='${d1}']`, { timeout: SURE });
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(!(await varMi(m.s, `[data-toplanacak='${s4}']`)) && (await varMi(m.s, `[data-toplanacak='${d2}']`)), "depoda yalnız deponun sayımları");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await satirRakamlari(m.s, "Bath Towel Grey"))?.bolumler === "Section 1: 10 · Section 2: 20", "depodaki havlu 10 ve 20");
import { yalnizBuAdres } from "../src/server/db/adres";
    await duzen(m.s, "Depo 1280 px", "main");
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(m.s, "4-depo-1280-acik-en");
import { yalnizBuAdres } from "../src/server/db/adres";
    // Adlarla toplanıp iptal edilen toplama: adlar geri gelir, ikinci bölüm takımı açılmaz
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.fill(`[data-bolum-adi='${d1}']`, "Front rack");
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.fill(`[data-bolum-adi='${d2}']`, "Back rack");
import { yalnizBuAdres } from "../src/server/db/adres";
    await guncel(m.s);
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.click("[data-stogu-topla]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.waitForURL(/\/sayim\/\d+$/, { timeout: SURE });
import { yalnizBuAdres } from "../src/server/db/adres";
    const iptal = belgeNo(m.s);
import { yalnizBuAdres } from "../src/server/db/adres";
    await b.belgeyiIptalEt(v.mudur, iptal, "Section names are wrong", db);
import { yalnizBuAdres } from "../src/server/db/adres";
    await ac(m.s, `${TOPLA}?yer=${v.depo}`);
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.waitForSelector(`[data-toplanacak='${d1}']`, { timeout: SURE });
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await m.s.inputValue(`[data-bolum-adi='${d1}']`)) === "Front rack" && (await m.s.inputValue(`[data-bolum-adi='${d2}']`)) === "Back rack", "iptal edilen toplamanın adları geri gelir");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(new RegExp(`come from total #${iptal}`).test(await metinOf(m.s, "main")), "adların nereden geldiği yazar");
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(m.s, "4-iptalden-sonra-1280-acik-en");
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.click("[data-stogu-topla]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.waitForURL(/\/sayim\/\d+$/, { timeout: SURE });
import { yalnizBuAdres } from "../src/server/db/adres";
    const depoToplami = belgeNo(m.s);
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await sql`SELECT 1 FROM magaza_depo_bolumleri WHERE depo_id = ${v.depo}`).length === 2, "ikinci bölüm takımı açılmadı");
import { yalnizBuAdres } from "../src/server/db/adres";
    await kasa.sonuc(depoToplami);
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await kasa.uygula(depoToplami)) === "uygulandi" && kasa.stok(v.depo, havlu) === 30 && kasa.stok(null, havlu) === 7, "depo 30, mağaza yine 7");
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
    console.log("5. Türkçe mağaza, 320 px, koyu");
import { yalnizBuAdres } from "../src/server/db/adres";
    const t = await oturumlu(v.tr1, telefon(320, { colorScheme: "dark", locale: "tr-TR" }));
import { yalnizBuAdres } from "../src/server/db/adres";
    await ac(t.s, TOPLA);
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(/Aynı yer iki kez mi sayıldı/.test(await metinOf(t.s, "[data-sorular]")), "aynı ürünleri bulan iki sayım sorulur");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await kapali(t.s, "[data-stogu-topla]")) && /soruyu yanıtlayın/.test(await metinOf(t.s, "[data-toplama-eksigi]")), "yanıtlanmadan toplanmaz");
import { yalnizBuAdres } from "../src/server/db/adres";
    await duzen(t.s, "Soru (Türkçe) 320 px", "main", true);
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(t.s, "5-soru-320-koyu-tr");
import { yalnizBuAdres } from "../src/server/db/adres";
    const secenek = await t.s.evaluate(() => [...document.querySelectorAll("[data-yanit-secenegi]")].map((x) => x.getAttribute("data-yanit-secenegi")));
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(secenek.length === 2, `iki yanıt (${secenek.join(", ")})`);
import { yalnizBuAdres } from "../src/server/db/adres";
    await t.s.click("[data-yanit-secenegi='ayni']");
import { yalnizBuAdres } from "../src/server/db/adres";
    await guncel(t.s);
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await t.s.inputValue(`[data-bolum-adi='${t1}']`)) === (await t.s.inputValue(`[data-bolum-adi='${t2}']`)), "iki sayım aynı bölümün adını alır");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(/yeni sayımında bulunmadı/.test(await metinOf(t.s, "[data-onizleme]")), "yalnız eskisinde bulunan ürün listelenir");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(!(await kapali(t.s, "[data-stogu-topla]")), "yanıtlanınca düğme açılır");
import { yalnizBuAdres } from "../src/server/db/adres";
    await duzen(t.s, "Yanıtlanmış (Türkçe) 320 px", "main", true);
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(t.s, "5-yanitlanmis-320-koyu-tr");
import { yalnizBuAdres } from "../src/server/db/adres";
    await t.s.click("[data-stogu-topla]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await t.s.waitForURL(/\/sayim\/\d+$/, { timeout: SURE });
import { yalnizBuAdres } from "../src/server/db/adres";
    const tr = belgeNo(t.s);
import { yalnizBuAdres } from "../src/server/db/adres";
    // Toplayanın yetkisi kasa yanıtlamadan alındı
import { yalnizBuAdres } from "../src/server/db/adres";
    await sql`UPDATE users SET active = false WHERE id = ${v.tr1.id}`;
import { yalnizBuAdres } from "../src/server/db/adres";
    await kasaTr.sonuc(tr);
import { yalnizBuAdres } from "../src/server/db/adres";
    const t2s = await oturumlu(v.tr2, telefon(320, { colorScheme: "dark", locale: "tr-TR" }));
import { yalnizBuAdres } from "../src/server/db/adres";
    await git(t2s.s, `${SAYIM}/${tr}`);
import { yalnizBuAdres } from "../src/server/db/adres";
    await t2s.s.waitForSelector("[data-toplamayi-onayla]", { timeout: SURE });
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await ozellikOf(t2s.s, "[data-toplama-belgesi]", "data-engel")) === "kisi" && /yetkisi bu arada değişti/.test(await metinOf(t2s.s, "[data-toplama-belgesi]")), "onayın neden beklediği yazar");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(!/Saymaya devam/.test(await metinOf(t2s.s, "main")), "toplamada saymaya devam yok");
import { yalnizBuAdres } from "../src/server/db/adres";
    await duzen(t2s.s, "Onay bekleyen toplama (Türkçe) 320 px", "main", true);
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(t2s.s, "5-onay-bekliyor-320-koyu-tr");
import { yalnizBuAdres } from "../src/server/db/adres";
    await t2s.s.click("[data-toplamayi-onayla]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await bekle(async () => (await belgeOf(tr)).durum === "onaylandi", 20_000, "ikinci yetkili onaylayamadı");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await kasaTr.uygula(tr)) === "uygulandi", "kasa uyguladı");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(kasaTr.stok(null, v.urunTr[0]) === 4 && kasaTr.stok(null, v.urunTr[1]) === 5, `aynı yer toplanmadı: yenisi 5, yalnız eskisinde olan 4 (${kasaTr.stok(null, v.urunTr[0])}, ${kasaTr.stok(null, v.urunTr[1])})`);
import { yalnizBuAdres } from "../src/server/db/adres";
    const p = await oturumlu(v.p, telefon(390));
import { yalnizBuAdres } from "../src/server/db/adres";
    await git(p.s, TOPLA);
import { yalnizBuAdres } from "../src/server/db/adres";
    await bekle(async () => !new URL(p.s.url()).pathname.endsWith("/topla"), SURE, "personel toplama ekranında kaldı");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(!(await varMi(p.s, "[data-sayim-topla]")), "personel ekrana giremez");
import { yalnizBuAdres } from "../src/server/db/adres";
    await listeyiAc(p.s);
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(!(await varMi(p.s, "[data-sayimlari-topla]")), "personelde düğme yok");
import { yalnizBuAdres } from "../src/server/db/adres";
  } catch (e) {
import { yalnizBuAdres } from "../src/server/db/adres";
    hatalar.push(e instanceof Error ? e.message : String(e));
import { yalnizBuAdres } from "../src/server/db/adres";
    console.error(e);
import { yalnizBuAdres } from "../src/server/db/adres";
  } finally {
import { yalnizBuAdres } from "../src/server/db/adres";
    await tarayici.close().catch(() => {});
import { yalnizBuAdres } from "../src/server/db/adres";
    if (sunucu) await sunucuyuKapat(sunucu);
import { yalnizBuAdres } from "../src/server/db/adres";
    await sql.end();
import { yalnizBuAdres } from "../src/server/db/adres";
    await db.$client.end();
import { yalnizBuAdres } from "../src/server/db/adres";
  }
import { yalnizBuAdres } from "../src/server/db/adres";
  console.log(hatalar.length ? `\n${hatalar.length} HATA:\n- ${hatalar.join("\n- ")}` : "\nHepsi geçti.");
import { yalnizBuAdres } from "../src/server/db/adres";
  process.exit(hatalar.length ? 1 : 0);
import { yalnizBuAdres } from "../src/server/db/adres";
}
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
void main();
import { yalnizBuAdres } from "../src/server/db/adres";
