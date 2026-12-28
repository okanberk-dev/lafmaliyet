/**
import { yalnizBuAdres } from "../src/server/db/adres";
 * Bölüm adlarının ve Mağaza'nın bölüm sayımının gerçek tarayıcı denemesi (docs/MAGAZA-STOK.md §16 › Bölüm adları, Mağaza'nın
import { yalnizBuAdres } from "../src/server/db/adres";
 * bölümleri). Deponun bölüm sayımı magaza-bolum-sayimi-e2e.ts'tedir; kasa burada da zamanlı benzetimle öykünülür
import { yalnizBuAdres } from "../src/server/db/adres";
 * (tests/helpers/zamanli-kasa.ts). İki mağazada da İç depolar kapalı.
import { yalnizBuAdres } from "../src/server/db/adres";
 *
import { yalnizBuAdres } from "../src/server/db/adres";
 * 1. Bölümü olmayan mağazada personel (390 px) bölüm sayımını seçer: ad alanı kendiliğinden açıktır, yazdığı ad eklenir ve seçilir;
import { yalnizBuAdres } from "../src/server/db/adres";
 *    aynı ad başka yazımla yeniden açılmaz, benzeyen ad sorulur. Eski raf notları ad olarak önerilir.
import { yalnizBuAdres } from "../src/server/db/adres";
 * 2. Sayarken: bağlantı kesikken yazılan ad hemen şimdiki bölüm olur, okutmalar bağlantı gelince o bölüme yazılır. Ad alanı açıkken
import { yalnizBuAdres } from "../src/server/db/adres";
 *    okutulan barkod ne ad olur ne okutma. Kamera penceresinde yeni bölüm, gösterilen kod ona yazılır.
import { yalnizBuAdres } from "../src/server/db/adres";
 * 3. Yetkili (1280 px) sayarken adı değiştirir; telefonda yeni ad görünür.
import { yalnizBuAdres } from "../src/server/db/adres";
 * 4. Onay: mağazanın toplamı bölümlerin toplamıdır. Satıştan sonra Stok özeti çıkanı bölümü bilinmeyen diye yazar, "Bölümsüz" yazmaz.
import { yalnizBuAdres } from "../src/server/db/adres";
 * 5. Yalnız bir bölüm yeniden sayılır: öbürleri olduğu gibi kalır, satılan yeniden düşülmez.
import { yalnizBuAdres } from "../src/server/db/adres";
 * 6. Mağazanın bölümleri sayfası (320 ve 1280 px): ekle, adını değiştir, arşivle, geri al, "Bu bölümü say".
import { yalnizBuAdres } from "../src/server/db/adres";
 * 7. Yakında tam sayılmış mağazada tam sayım seçilince uyarı ve bölüm sayımına geçiş.
import { yalnizBuAdres } from "../src/server/db/adres";
 * Ad yazılırken okutulan kod ada girmez, yazılan kalır (sayım açarken, sayarken, bölümler sayfasında); yazılıp eklenmemiş ad sayım açılırken
import { yalnizBuAdres } from "../src/server/db/adres";
 * eklenir. Sunucu canlıdaki gibi UTC'de çalışır, saatler mağazanınkidir.
import { yalnizBuAdres } from "../src/server/db/adres";
 * Her ekranda yatay taşma yok, bölüm listesinin her düğmesi 320 pikselde ulaşılır, düğmeler en az 44 px; İngilizce mağazada Türkçe harf yok. Türkçe mağazada aynı ekranlar koyu görünümde.
import { yalnizBuAdres } from "../src/server/db/adres";
 *
import { yalnizBuAdres } from "../src/server/db/adres";
 *   E2E_DATABASE_URL=postgres://localhost/lm_bolum_e2e npx tsx scripts/magaza-bolumleri-e2e.ts
import { yalnizBuAdres } from "../src/server/db/adres";
 *
import { yalnizBuAdres } from "../src/server/db/adres";
 * Seçenekler (ortam): E2E_PORT (3936), E2E_EKRAN (ekran görüntülerinin klasörü; verilmezse alınmaz), E2E_GELISTIRME=1 (derleme yerine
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
import { sahteKamera } from "./sahte-kamera";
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
const PORT = Number(process.env.E2E_PORT ?? 3936);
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
const SUBE = "e2e-magbol";
import { yalnizBuAdres } from "../src/server/db/adres";
const SUBE_TR = "e2e-magbol-tr";
import { yalnizBuAdres } from "../src/server/db/adres";
const EPOSTALAR = ["e2e-magbol-mudur@ornek.test", "e2e-magbol-p1@ornek.test", "e2e-magbol-tr@ornek.test"];
import { yalnizBuAdres } from "../src/server/db/adres";
const SAYIM = "/panel/magaza/sayim";
import { yalnizBuAdres } from "../src/server/db/adres";
const BOLUMLER = "/panel/magaza/bolumler";
import { yalnizBuAdres } from "../src/server/db/adres";
const OZET = "/panel/magaza/stok";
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
  waitForFunction<A>(f: (a: A) => unknown, a?: A, o?: Record<string, unknown>): Promise<unknown>;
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
  isDisabled(s: string): Promise<boolean>;
import { yalnizBuAdres } from "../src/server/db/adres";
  isChecked(s: string): Promise<boolean>;
import { yalnizBuAdres } from "../src/server/db/adres";
  keyboard: { type(t: string, o?: { delay?: number }): Promise<void>; press(k: string): Promise<void> };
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
  setOffline(v: boolean): Promise<void>;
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
const kodOf = (i: number) => ean13(`628${String(700 + i).padStart(9, "0")}`);
import { yalnizBuAdres } from "../src/server/db/adres";
const URUNLER = ["Bath Towel Grey", "Glass Jar", "Table Runner Linen"];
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
  const ozellik = sql.array(["barkod", "varyant", "stok", "malkabul", "sayim"]);
import { yalnizBuAdres } from "../src/server/db/adres";
  for (const [id, ad, ulke, para, dil, sira] of [
import { yalnizBuAdres } from "../src/server/db/adres";
    [SUBE, "Karen sections E2E", "KE", "KES", "en", 59],
import { yalnizBuAdres } from "../src/server/db/adres";
    [SUBE_TR, "Mağaza bölümleri E2E", "TR", "TRY", "tr", 60],
import { yalnizBuAdres } from "../src/server/db/adres";
  ] as const) {
import { yalnizBuAdres } from "../src/server/db/adres";
    await sql`DELETE FROM branches WHERE id = ${id}`;
import { yalnizBuAdres } from "../src/server/db/adres";
    await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order, country, currency, business_type, sector, locale, features)
import { yalnizBuAdres } from "../src/server/db/adres";
              VALUES (${id}, ${ad}, 'fiziksel', 'asilpos', true, ${sira}, ${ulke}, ${para}, 'perakende', 'ev_yasam', ${dil}, ${ozellik})`;
import { yalnizBuAdres } from "../src/server/db/adres";
    await sql`INSERT INTO integration_state (key, value) VALUES (${`pos_kasa_stok:${id}`}, ${sql.json({ seviye: 4, at: new Date().toISOString() })}) ON CONFLICT (key) DO UPDATE SET value = excluded.value`;
import { yalnizBuAdres } from "../src/server/db/adres";
  }
import { yalnizBuAdres } from "../src/server/db/adres";
  const urunAc = async (sube: string, ad: string, i: number) => (await sql<{ id: number }[]>`INSERT INTO perakende_urunler (branch_id, ad, barkod, kategori_yolu, satis_birimi, fiyat) VALUES (${sube}, ${ad}, ${kodOf(i)}, 'Bedroom', 'adet', ${100_000 + i}) RETURNING id`)[0].id;
import { yalnizBuAdres } from "../src/server/db/adres";
  const urun: number[] = [];
import { yalnizBuAdres } from "../src/server/db/adres";
  for (const [i, ad] of URUNLER.entries()) urun.push(await urunAc(SUBE, ad, i));
import { yalnizBuAdres } from "../src/server/db/adres";
  return {
import { yalnizBuAdres } from "../src/server/db/adres";
    mudur: await kisi("Wanjiru", EPOSTALAR[0], "manager", SUBE),
import { yalnizBuAdres } from "../src/server/db/adres";
    p1: await kisi("Otieno", EPOSTALAR[1], "staff", SUBE),
import { yalnizBuAdres } from "../src/server/db/adres";
    tr: await kisi("Deniz", EPOSTALAR[2], "manager", SUBE_TR),
import { yalnizBuAdres } from "../src/server/db/adres";
    urun,
import { yalnizBuAdres } from "../src/server/db/adres";
    urunTr: await urunAc(SUBE_TR, "Nevresim takımı çift kişilik bej", 0),
import { yalnizBuAdres } from "../src/server/db/adres";
  };
import { yalnizBuAdres } from "../src/server/db/adres";
}
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
const telefon = (width: number, o: Record<string, unknown> = {}) => ({ viewport: { width, height: 720 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: "en-GB", ...o });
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
const bekleyen = (s: Sayfa) => s.evaluate(() => Number(document.querySelector("[data-kuyruk]")?.getAttribute("data-bekleyen") ?? -1));
import { yalnizBuAdres } from "../src/server/db/adres";
/** Son okutma kuyruğa yazılmadan da sıfır görünür: arka arkaya iki kez boş olmalı */
import { yalnizBuAdres } from "../src/server/db/adres";
const bosKuyruk = (s: Sayfa) =>
import { yalnizBuAdres } from "../src/server/db/adres";
  bekle(
import { yalnizBuAdres } from "../src/server/db/adres";
    async () => {
import { yalnizBuAdres } from "../src/server/db/adres";
      if ((await bekleyen(s)) !== 0) return false;
import { yalnizBuAdres } from "../src/server/db/adres";
      await new Promise((r) => setTimeout(r, 400));
import { yalnizBuAdres } from "../src/server/db/adres";
      return (await bekleyen(s)) === 0;
import { yalnizBuAdres } from "../src/server/db/adres";
    },
import { yalnizBuAdres } from "../src/server/db/adres";
    30_000,
import { yalnizBuAdres } from "../src/server/db/adres";
    "kuyruk boşalmadı",
import { yalnizBuAdres } from "../src/server/db/adres";
  );
import { yalnizBuAdres } from "../src/server/db/adres";
/** Okuyucu gibi: karakterler ve Enter; satır çizilene kadar */
import { yalnizBuAdres } from "../src/server/db/adres";
async function okut(s: Sayfa, kod: string, kez = 1): Promise<void> {
import { yalnizBuAdres } from "../src/server/db/adres";
  await s.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
import { yalnizBuAdres } from "../src/server/db/adres";
  for (let i = 0; i < kez; i++) {
import { yalnizBuAdres } from "../src/server/db/adres";
    const once = await s.evaluate(() => window.__sayimCizim?.length ?? 0);
import { yalnizBuAdres } from "../src/server/db/adres";
    // Tuşlar sayfanın içinden, tek seferde: yavaş makinede kod ortasından bölünüp iki okutma olmasın
import { yalnizBuAdres } from "../src/server/db/adres";
    await s.evaluate((tuslar) => {
import { yalnizBuAdres } from "../src/server/db/adres";
      for (const key of tuslar) document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
import { yalnizBuAdres } from "../src/server/db/adres";
    }, [...kod, "Enter"]);
import { yalnizBuAdres } from "../src/server/db/adres";
    await s.waitForFunction((n) => (window.__sayimCizim?.length ?? 0) > n, once, { timeout: 15_000 });
import { yalnizBuAdres } from "../src/server/db/adres";
  }
import { yalnizBuAdres } from "../src/server/db/adres";
}
import { yalnizBuAdres } from "../src/server/db/adres";
async function duzen(s: Sayfa, ad: string, alan: string, turkce = false): Promise<void> {
import { yalnizBuAdres } from "../src/server/db/adres";
  // Pencereler alttan kayarak gelir: hareket bitsin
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
/** Alandaki her düğme ve bağlantı ekranın içinde ve üstü açık: kaydırınca orta noktasına basılır */
import { yalnizBuAdres } from "../src/server/db/adres";
async function ulasilir(s: Sayfa, ad: string, alan: string): Promise<void> {
import { yalnizBuAdres } from "../src/server/db/adres";
  const disarida = await s.evaluate((q) => {
import { yalnizBuAdres } from "../src/server/db/adres";
    const genislik = document.documentElement.clientWidth;
import { yalnizBuAdres } from "../src/server/db/adres";
    return [...document.querySelectorAll<HTMLElement>(q)].flatMap((e) => {
import { yalnizBuAdres } from "../src/server/db/adres";
      e.scrollIntoView({ block: "center" });
import { yalnizBuAdres } from "../src/server/db/adres";
      const k = e.getBoundingClientRect();
import { yalnizBuAdres } from "../src/server/db/adres";
      if (!k.width) return [];
import { yalnizBuAdres } from "../src/server/db/adres";
      const ust = document.elementFromPoint(k.left + k.width / 2, k.top + k.height / 2);
import { yalnizBuAdres } from "../src/server/db/adres";
      return k.left >= 0 && k.right <= genislik && ust && (e.contains(ust) || ust.contains(e)) ? [] : [`${e.getAttribute("aria-label") ?? e.textContent?.trim().slice(0, 24)} ${Math.round(k.left)}…${Math.round(k.right)}`];
import { yalnizBuAdres } from "../src/server/db/adres";
    });
import { yalnizBuAdres } from "../src/server/db/adres";
  }, `${alan} button, ${alan} a`);
import { yalnizBuAdres } from "../src/server/db/adres";
  denetle(!disarida.length, `${ad}: her düğmeye ulaşılır${disarida.length ? ` (${disarida.join(", ")})` : ""}`);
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
  const kasaModulleri = { belge: b, kasa: await import("../src/server/perakende/stok-kasa"), cikti: await import("../src/server/perakende/stok-kasa-cikti") };
import { yalnizBuAdres } from "../src/server/db/adres";
  const { ZamanliKasa: Kasa } = await import("../tests/helpers/zamanli-kasa");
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
    s.on("pageerror", (e) => hatalar.push(`sayfa hatası (${k.name}): ${e.message}`));
import { yalnizBuAdres } from "../src/server/db/adres";
    await s.addInitScript(`var __name = (f) => f; window.__yerelKalsin = false; (${sahteKamera.toString()})();`);
import { yalnizBuAdres } from "../src/server/db/adres";
    // Sunucunun çizdiğiyle tarayıcınınki ayrışırsa React yalnız geliştirme sunucusunda söyler. Ekran görüntüsü alınırken imleç
import { yalnizBuAdres } from "../src/server/db/adres";
    // gizlenir (caret-color): sayfa o sırada canlanıyorsa çıkan fark sayfanın değildir
import { yalnizBuAdres } from "../src/server/db/adres";
    s.on("console", (k) => {
import { yalnizBuAdres } from "../src/server/db/adres";
      if (/hydrat/i.test(k.text()) && !/caret-color/.test(k.text())) hatalar.push(`sunucu ve tarayıcı ayrıştı, ${s.url()}: ${k.text().slice(0, 4000)}`);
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
    // Geliştirme sunucusunun göstergesi görüntüye girmesin
import { yalnizBuAdres } from "../src/server/db/adres";
    await s.evaluate(() => document.querySelectorAll<HTMLElement>("nextjs-portal").forEach((x) => (x.style.display = "none")));
import { yalnizBuAdres } from "../src/server/db/adres";
    await s.screenshot({ path: join(EKRAN, `${ad}.png`), fullPage: tam });
import { yalnizBuAdres } from "../src/server/db/adres";
  };
import { yalnizBuAdres } from "../src/server/db/adres";
  const git = (s: Sayfa, yol: string) => s.goto(`${BASE}${yol}`, { waitUntil: GELISTIRME ? "load" : "networkidle", timeout: SURE });
import { yalnizBuAdres } from "../src/server/db/adres";
  const hazir = (s: Sayfa) => s.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: SURE });
import { yalnizBuAdres } from "../src/server/db/adres";
  const belgeNo = (s: Sayfa) => Number(/\/(\d+)(\?|$)/.exec(s.url())![1]);
import { yalnizBuAdres } from "../src/server/db/adres";
  const durumOf = async (id: number) => (await sql<{ durum: string }[]>`SELECT durum FROM magaza_stok_belgeleri WHERE id = ${id}`)[0].durum;
import { yalnizBuAdres } from "../src/server/db/adres";
  /** Belgenin okutmaları, bölüm adıyla */
import { yalnizBuAdres } from "../src/server/db/adres";
  const okutulan = async (id: number) =>
import { yalnizBuAdres } from "../src/server/db/adres";
    Object.fromEntries((await sql<{ ad: string | null; n: number }[]>`SELECT d.ad, sum(o.adet)::int AS n FROM magaza_stok_okutmalari o LEFT JOIN magaza_depo_bolumleri d ON d.id = o.bolum_id WHERE o.belge_id = ${id} GROUP BY 1 ORDER BY 1`).map((x) => [x.ad ?? "yok", x.n]));
import { yalnizBuAdres } from "../src/server/db/adres";
  const bolumNo = async (sube: string, ad: string) => (await sql<{ id: number }[]>`SELECT id FROM magaza_depo_bolumleri WHERE branch_id = ${sube} AND depo_id IS NULL AND ad = ${ad}`)[0]?.id;
import { yalnizBuAdres } from "../src/server/db/adres";
  /** Ürünün bölümlerdeki kaydı, adla */
import { yalnizBuAdres } from "../src/server/db/adres";
  const kayit = async (urun: number) =>
import { yalnizBuAdres } from "../src/server/db/adres";
    Object.fromEntries((await sql<{ ad: string; n: number }[]>`SELECT d.ad, sum(h.miktar)::int AS n FROM magaza_stok_bolum_hareketleri h JOIN magaza_depo_bolumleri d ON d.id = h.bolum_id WHERE h.urun_id = ${urun} GROUP BY 1 HAVING sum(h.miktar) <> 0 ORDER BY 1`).map((x) => [x.ad, x.n]));
import { yalnizBuAdres } from "../src/server/db/adres";
  const simdikiBolum = (s: Sayfa) => metinOf(s, "[data-bolum-secici]");
import { yalnizBuAdres } from "../src/server/db/adres";
  /** Şimdiki bölümün listesinden yeni ad */
import { yalnizBuAdres } from "../src/server/db/adres";
  const adAlani = async (s: Sayfa) => {
import { yalnizBuAdres } from "../src/server/db/adres";
    await s.click("[data-bolum-secici]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await s.click("dialog[open] [data-yeni-bolum-ac]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await s.waitForSelector("dialog[open] [data-bolumun-adi]");
import { yalnizBuAdres } from "../src/server/db/adres";
  };
import { yalnizBuAdres } from "../src/server/db/adres";
  const bitirVeOnayla = async (kim: Sayfa, mudur: Sayfa, kasa: InstanceType<typeof Kasa>, id: number, yanitlar: string[]) => {
import { yalnizBuAdres } from "../src/server/db/adres";
    await kim.click("[data-sayim-bitir]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await bekle(async () => !(await kim.isDisabled("[data-bitir-onay]")), 20_000, "Bitir açılmadı");
import { yalnizBuAdres } from "../src/server/db/adres";
    await kim.click("[data-bitir-onay]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await bekle(async () => (await durumOf(id)) === "kasada", 20_000, "sayım bitmedi");
import { yalnizBuAdres } from "../src/server/db/adres";
    await kasa.sonuc(id);
import { yalnizBuAdres } from "../src/server/db/adres";
    await git(mudur, `${SAYIM}/${id}`);
import { yalnizBuAdres } from "../src/server/db/adres";
    await mudur.waitForSelector("[data-bolum-onay-paneli]", { timeout: SURE });
import { yalnizBuAdres } from "../src/server/db/adres";
    for (const y of yanitlar) await mudur.click(y);
import { yalnizBuAdres } from "../src/server/db/adres";
  };
import { yalnizBuAdres } from "../src/server/db/adres";
  const uygula = async (mudur: Sayfa, kasa: InstanceType<typeof Kasa>, id: number) => {
import { yalnizBuAdres } from "../src/server/db/adres";
    await mudur.click("[data-onayla]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await mudur.click("[data-onay-onay]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await bekle(async () => (await durumOf(id)) === "onaylandi", 20_000, "onaylanmadı");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await kasa.uygula(id)) === "uygulandi", "kasa rakamları kabul etti");
import { yalnizBuAdres } from "../src/server/db/adres";
  };
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
  try {
import { yalnizBuAdres } from "../src/server/db/adres";
    const v = await hazirla(sql);
import { yalnizBuAdres } from "../src/server/db/adres";
    const [havlu, kavanoz] = v.urun;
import { yalnizBuAdres } from "../src/server/db/adres";
    const kasa = new Kasa(db, SUBE, "KASA-e2e-magbol", kasaModulleri);
import { yalnizBuAdres } from "../src/server/db/adres";
    const kasaTr = new Kasa(db, SUBE_TR, "KASA-e2e-magbol-tr", kasaModulleri);
import { yalnizBuAdres } from "../src/server/db/adres";
    // Kasada eski bir bakiye: havlu 4 (yanlış), kavanoz 6
import { yalnizBuAdres } from "../src/server/db/adres";
    kasa.oyna(null, havlu, Date.now() - 7_200_000, 4);
import { yalnizBuAdres } from "../src/server/db/adres";
    kasa.oyna(null, kavanoz, Date.now() - 7_200_000, 6);
import { yalnizBuAdres } from "../src/server/db/adres";
    kasaTr.oyna(null, v.urunTr, Date.now() - 7_200_000, 9);
import { yalnizBuAdres } from "../src/server/db/adres";
    await kasa.ozet();
import { yalnizBuAdres } from "../src/server/db/adres";
    await kasaTr.ozet();
import { yalnizBuAdres } from "../src/server/db/adres";
    // Açılış sayımı yapılmış, raf notu yazılmış mağaza: iki ay önceki bölümsüz sayım
import { yalnizBuAdres } from "../src/server/db/adres";
    for (const [sube, kisi, urun] of [[SUBE, v.mudur, havlu], [SUBE_TR, v.tr, v.urunTr]] as const) {
import { yalnizBuAdres } from "../src/server/db/adres";
      const once = new Date(Date.now() - 60 * 86_400_000);
import { yalnizBuAdres } from "../src/server/db/adres";
      const [{ id }] = await sql<{ id: number }[]>`INSERT INTO magaza_stok_belgeleri (branch_id, tur, durum, kapsam, acilis, surum, acan_id, acildi_at, bitti_at, onaylandi_at, uygulandi_at)
import { yalnizBuAdres } from "../src/server/db/adres";
        VALUES (${sube}, 'sayim', 'uygulandi', 'tam', true, 1, ${kisi.id}, ${once}, ${once}, ${once}, ${once}) RETURNING id`;
import { yalnizBuAdres } from "../src/server/db/adres";
      await sql`INSERT INTO magaza_stok_okutmalari (id, belge_id, urun_id, adet, zaman, istemci_zamani, cihaz, kisi_id, kisi_adi, bolum) VALUES (${randomUUID()}, ${id}, ${urun}, 1, ${once}, ${once}, 'telefon-eski-1', ${kisi.id}, ${kisi.name}, ${sube === SUBE ? "Shelf by the door" : "Kapı yanı raf"})`;
import { yalnizBuAdres } from "../src/server/db/adres";
    }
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
      for (const yol of [`${SAYIM}/yeni`, `${SAYIM}/1`, SAYIM, BOLUMLER, OZET]) await git(isin.s, yol);
import { yalnizBuAdres } from "../src/server/db/adres";
      await isin.baglam.close();
import { yalnizBuAdres } from "../src/server/db/adres";
    }
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
    console.log("1. Bölümü olmayan mağazada aç (personel, 390 px)");
import { yalnizBuAdres } from "../src/server/db/adres";
    const p = await oturumlu(v.p1, telefon(390));
import { yalnizBuAdres } from "../src/server/db/adres";
    await git(p.s, `${SAYIM}/yeni`);
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.click("[data-kapsam-secenegi='bolum'] input");
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.waitForSelector("[data-yeni-bolum-formu] [data-bolumun-adi]");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(/no sections yet/.test(await metinOf(p.s, "[data-bolum-secimi]")), "ad alanı kendiliğinden açık, ne yazılacağı yazılı");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(/Counting a section with the same name again only changes that section's amount/.test(await metinOf(p.s, "[data-bolum-kurali]")), "kural tek cümle");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(/Shelf by the door/.test(await metinOf(p.s, "[data-raf-notu-onerileri]")), "eski raf notu ad olarak önerilir");
import { yalnizBuAdres } from "../src/server/db/adres";
    await duzen(p.s, "Bölümü olmayan mağaza 390 px", "main form");
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(p.s, "1-ilk-bolum-390-acik-en");
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.fill("[data-bolumun-adi]", "Aisle 1");
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.keyboard.type(kodOf(1), { delay: 4 });
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.keyboard.press("Enter");
import { yalnizBuAdres } from "../src/server/db/adres";
    await bekle(async () => /was not added to the name/.test(await metinOf(p.s, "[data-yeni-bolum-formu]")), 15_000, "ad yazılırken okutulan kod söylenmedi");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await p.s.inputValue("[data-bolumun-adi]")) === "Aisle 1" && (await p.s.$$("[data-sayilacak-bolum]")).length === 0, "ad yazılırken okutulan kod ada girmez, yazılan kalır");
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(p.s, "1-okutma-ada-girmez-390-acik-en");
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.click("[data-ekle-ve-sec]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.waitForSelector("[data-sayilacak-bolum]:checked", { timeout: SURE });
import { yalnizBuAdres } from "../src/server/db/adres";
    const koridor = await bolumNo(SUBE, "Aisle 1");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await ozellikOf(p.s, "[data-sayilacak-bolum]:checked", "data-sayilacak-bolum")) === String(koridor), "yeni bölüm eklendi ve işaretlendi");
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.click("[data-yeni-bolum-ac]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.fill("[data-bolumun-adi]", "  AISLE   1 ");
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.click("[data-ekle-ve-sec]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.waitForSelector("[data-yeni-bolum-formu]", { state: "detached" });
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await p.s.$$("[data-sayilacak-bolum]")).length === 1, "aynı ad başka yazımla yeniden açılmaz");
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.click("[data-yeni-bolum-ac]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.fill("[data-bolumun-adi]", "Aisle-1");
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.click("[data-ekle-ve-sec]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.waitForSelector("[data-bolum-adi-sorusu='benzer']");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(/Did you mean “Aisle 1”/.test(await metinOf(p.s, "[data-bolum-adi-sorusu]")), "benzeyen ad sorulur");
import { yalnizBuAdres } from "../src/server/db/adres";
    await duzen(p.s, "Benzeyen ad sorusu 390 px", "main form");
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(p.s, "1-benzer-ad-390-acik-en");
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.click("[data-ad-evet]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.waitForSelector("[data-yeni-bolum-formu]", { state: "detached" });
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await p.s.$$("[data-sayilacak-bolum]")).length === 1 && !(await bolumNo(SUBE, "Aisle-1")), "evet deyince yeni bölüm açılmaz");
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.click("main form button[type='submit']");
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.waitForURL(/\/sayim\/\d+$/, { timeout: SURE });
import { yalnizBuAdres } from "../src/server/db/adres";
    const id = belgeNo(p.s);
import { yalnizBuAdres } from "../src/server/db/adres";
    await hazir(p.s);
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
    console.log("2. Sayarken yeni ad (personel, 390 px)");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(/Aisle 1/.test(await simdikiBolum(p.s)), "tek bölüm kendiliğinden seçili");
import { yalnizBuAdres } from "../src/server/db/adres";
    await okut(p.s, kodOf(0), 5);
import { yalnizBuAdres } from "../src/server/db/adres";
    await adAlani(p.s);
import { yalnizBuAdres } from "../src/server/db/adres";
    const cizim = await p.s.evaluate(() => window.__sayimCizim?.length ?? 0);
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.keyboard.type(kodOf(1), { delay: 4 });
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.keyboard.press("Enter");
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.waitForSelector("dialog[open] [data-bolum-adi-hatasi]");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await p.s.inputValue("dialog[open] [data-bolumun-adi]")) === "" && (await p.s.evaluate(() => window.__sayimCizim?.length ?? 0)) === cizim, "ad alanına okutulan barkod ne ad olur ne okutma");
import { yalnizBuAdres } from "../src/server/db/adres";
    await duzen(p.s, "Sayarken ad alanı 390 px", "dialog[open]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(p.s, "2-barkod-ad-olmaz-390-acik-en", false);
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.baglam.setOffline(true);
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.fill("dialog[open] [data-bolumun-adi]", "Behind the till");
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.click("dialog[open] [data-ekle-ve-sec]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await bekle(async () => /Behind the till/.test(await simdikiBolum(p.s)) && !(await varMi(p.s, "dialog[open]")), 15_000, "bağlantısız yazılan ad seçilmedi");
import { yalnizBuAdres } from "../src/server/db/adres";
    await okut(p.s, kodOf(0), 4);
import { yalnizBuAdres } from "../src/server/db/adres";
    await okut(p.s, kodOf(1), 2);
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(!(await bolumNo(SUBE, "Behind the till")) && (await bekleyen(p.s)) > 0, "bağlantı yokken okutmalar telefonda bekler");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(/will be saved when the connection is back/.test(await metinOf(p.s, "[data-sayim-ekrani]")), "adın bağlantı gelince kaydedileceği yazar");
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(p.s, "2-baglantisiz-390-acik-en");
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.baglam.setOffline(false);
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.evaluate(() => window.dispatchEvent(new Event("online")));
import { yalnizBuAdres } from "../src/server/db/adres";
    await bosKuyruk(p.s);
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(JSON.stringify(await okutulan(id)) === JSON.stringify({ "Aisle 1": 5, "Behind the till": 6 }), `okutmalar kendi bölümünde (${JSON.stringify(await okutulan(id))})`);
import { yalnizBuAdres } from "../src/server/db/adres";
    const kasaArkasi = await bolumNo(SUBE, "Behind the till");
import { yalnizBuAdres } from "../src/server/db/adres";
    await bekle(async () => (await ozellikOf(p.s, "[data-bolum-secici]", "data-bolum-secici")) === String(kasaArkasi), 15_000, "seçim sunucunun numarasına geçmedi");
import { yalnizBuAdres } from "../src/server/db/adres";
    // Formdan gelinen sayfada kamera için sayfa bir kez yenilenir, pencere kendiliğinden açılıp dokunuş bekler
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.click("[data-kamera-dugmesi]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.waitForSelector("[data-kamera-penceresi][data-durum='dokunus'], [data-kamera-penceresi][data-durum='canli']", { timeout: SURE });
import { yalnizBuAdres } from "../src/server/db/adres";
    if (await varMi(p.s, "[data-kamera-baslat]")) await p.s.click("[data-kamera-baslat]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.waitForSelector("[data-kamera-penceresi][data-durum='canli']", { timeout: SURE });
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(/Behind the till/.test(await metinOf(p.s, "[data-kamera-secim]")), "sayfa yenilenince yazılan bölüm seçili kalır");
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.click("[data-kamera-secim]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.click("[data-kamera-secim-listesi] [data-yeni-bolum-ac]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await duzen(p.s, "Kamerada ad alanı 390 px", "[data-kamera-secim-listesi]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(p.s, "2-kamera-yeni-bolum-390-en", false);
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.fill("[data-kamera-secim-listesi] [data-bolumun-adi]", "Window");
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.click("[data-kamera-secim-listesi] [data-ekle-ve-sec]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await bekle(async () => /Window/.test(await metinOf(p.s, "[data-kamera-secim]")) && !(await varMi(p.s, "[data-kamera-secim-listesi]")), 15_000, "kamerada yeni bölüm seçilmedi");
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.waitForSelector("[data-kamera-penceresi][data-durum='canli']", { timeout: 15_000 });
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.evaluate((k) => void (window.__kamera!.kod = k), kodOf(1));
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.waitForFunction((k) => document.querySelector("[data-kamera-kod]")?.getAttribute("data-kamera-kod") === k, kodOf(1), { timeout: 20_000 });
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.evaluate(() => void (window.__kamera!.kod = null));
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(p.s, "2-kamera-390-en", false);
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.click("[data-kamera-kapat]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await bosKuyruk(p.s);
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await okutulan(id)).Window === 1, "kamerayla okutulan yeni bölüme yazıldı");
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
    console.log("3. Sayarken ad düzeltme (yetkili, 1280 px)");
import { yalnizBuAdres } from "../src/server/db/adres";
    const m = await oturumlu(v.mudur, BILGISAYAR);
import { yalnizBuAdres } from "../src/server/db/adres";
    await git(m.s, `${SAYIM}/${id}`);
import { yalnizBuAdres } from "../src/server/db/adres";
    await hazir(m.s);
import { yalnizBuAdres } from "../src/server/db/adres";
    const cam = await bolumNo(SUBE, "Window");
import { yalnizBuAdres } from "../src/server/db/adres";
    if (await varMi(m.s, "[data-bolum-secici]")) await m.s.click("[data-bolum-secici]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.click(`[data-bolum-kalemi='${cam}']`);
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.waitForSelector(`[data-bolum-adi-duzelt='${cam}']`);
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.fill("[data-bolum-adi-duzelt] [data-bolumun-adi]", "Front window");
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(m.s, "3-ad-duzelt-1280-acik-en", false);
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.click("[data-ad-kaydet]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await bekle(async () => (await bolumNo(SUBE, "Front window")) === cam, 15_000, "ad değişmedi");
import { yalnizBuAdres } from "../src/server/db/adres";
    await git(p.s, `${SAYIM}/${id}`);
import { yalnizBuAdres } from "../src/server/db/adres";
    await hazir(p.s);
import { yalnizBuAdres } from "../src/server/db/adres";
    await bekle(async () => /Front window/.test(await metinOf(p.s, "[data-sayilan-bolumler]")), 15_000, "telefonda yeni ad görünmedi");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(!(await varMi(p.s, "[data-bolum-kalemi]")), "personelde ad düzeltme yok");
import { yalnizBuAdres } from "../src/server/db/adres";
    await duzen(p.s, "Sayım ekranı 390 px", "[data-sayim-ekrani]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(p.s, "3-sayim-390-acik-en");
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
    console.log("4. Onay ve Stok özeti (yetkili, 1280 px)");
import { yalnizBuAdres } from "../src/server/db/adres";
    await bitirVeOnayla(p.s, m.s, kasa, id, []);
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(!/No section/.test(await metinOf(m.s, "[data-bolum-onay-paneli]")), "mağazanın onayında \"No section\" yazmaz");
import { yalnizBuAdres } from "../src/server/db/adres";
    await duzen(m.s, "Onay 1280 px", "[data-bolum-onay-paneli]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(m.s, "4-onay-1280-acik-en");
import { yalnizBuAdres } from "../src/server/db/adres";
    if (await m.s.isDisabled("[data-onayla]")) {
import { yalnizBuAdres } from "../src/server/db/adres";
      console.log(`    onay engeli: ${await ozellikOf(m.s, "[data-onay-engeli]", "data-onay-engeli")}`);
import { yalnizBuAdres } from "../src/server/db/adres";
      for (const y of ["[data-yanit='eksik']", "[data-yanit='sifirla']"]) if (await varMi(m.s, y)) await m.s.click(y);
import { yalnizBuAdres } from "../src/server/db/adres";
    }
import { yalnizBuAdres } from "../src/server/db/adres";
    await uygula(m.s, kasa, id);
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(kasa.stok(null, havlu) === 9 && JSON.stringify(await kayit(havlu)) === JSON.stringify({ "Aisle 1": 5, "Behind the till": 4 }), `havlu 5 + 4 = 9 (${kasa.stok(null, havlu)}, ${JSON.stringify(await kayit(havlu))})`);
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(kasa.stok(null, kavanoz) === 3, `kavanoz 2 + 1 = 3 (${kasa.stok(null, kavanoz)})`);
import { yalnizBuAdres } from "../src/server/db/adres";
    kasa.oyna(null, havlu, Date.now(), -2);
import { yalnizBuAdres } from "../src/server/db/adres";
    await kasa.ozet();
import { yalnizBuAdres } from "../src/server/db/adres";
    await git(m.s, OZET);
import { yalnizBuAdres } from "../src/server/db/adres";
    const satir = await m.s.evaluate((ad) => [...document.querySelectorAll("[data-stok-satiri]")].find((x) => x.textContent?.includes(ad))?.textContent ?? "", URUNLER[0]);
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(/Aisle 1: 5/.test(satir) && /Behind the till: 4/.test(satir) && /2/.test(satir) && /not known from which section/.test(satir) && !/No section/.test(satir), `çıkan mal bölümü bilinmeyen diye yazar (${satir})`);
import { yalnizBuAdres } from "../src/server/db/adres";
    await duzen(m.s, "Stok özeti 1280 px", "[data-stok-ozeti]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(m.s, "4-stok-ozeti-1280-acik-en");
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
    console.log("5. Yalnız bir bölüm yeniden sayılır");
import { yalnizBuAdres } from "../src/server/db/adres";
    await git(p.s, `${SAYIM}/yeni`);
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.waitForSelector("[data-sayilacak-bolumler]");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(await p.s.isChecked("[data-kapsam-secenegi='bolum'] input"), "bölümü olan mağazada bölüm sayımı önde gelir");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(/Last count/.test(await metinOf(p.s, "[data-sayilacak-bolumler]")) && !/\d+ pieces/.test(await metinOf(p.s, "[data-sayilacak-bolumler]")), "bölümün son sayım günü yazar, adedi yazmaz");
import { yalnizBuAdres } from "../src/server/db/adres";
    await duzen(p.s, "Kayıtlı bölümlerle aç 390 px", "main form");
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(p.s, "5-ac-390-acik-en");
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.click(`[data-sayilacak-bolum='${koridor}']`);
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.click("main form button[type='submit']");
import { yalnizBuAdres } from "../src/server/db/adres";
    await p.s.waitForURL(/\/sayim\/\d+$/, { timeout: SURE });
import { yalnizBuAdres } from "../src/server/db/adres";
    const ikinci = belgeNo(p.s);
import { yalnizBuAdres } from "../src/server/db/adres";
    await hazir(p.s);
import { yalnizBuAdres } from "../src/server/db/adres";
    // Koridor 1'den iki havlu satılmıştı: orada 3 bulunur
import { yalnizBuAdres } from "../src/server/db/adres";
    await okut(p.s, kodOf(0), 3);
import { yalnizBuAdres } from "../src/server/db/adres";
    await bosKuyruk(p.s);
import { yalnizBuAdres } from "../src/server/db/adres";
    await bitirVeOnayla(p.s, m.s, kasa, ikinci, []);
import { yalnizBuAdres } from "../src/server/db/adres";
    await duzen(m.s, "İkinci onay 1280 px", "[data-bolum-onay-paneli]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(m.s, "5-onay-1280-acik-en");
import { yalnizBuAdres } from "../src/server/db/adres";
    if (await m.s.isDisabled("[data-onayla]")) console.log(`    onay engeli: ${await ozellikOf(m.s, "[data-onay-engeli]", "data-onay-engeli")}`);
import { yalnizBuAdres } from "../src/server/db/adres";
    await uygula(m.s, kasa, ikinci);
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(kasa.stok(null, havlu) === 7 && JSON.stringify(await kayit(havlu)) === JSON.stringify({ "Aisle 1": 3, "Behind the till": 4 }), `satılan yeniden düşülmez, toplam 3 + 4 = 7 (${kasa.stok(null, havlu)}, ${JSON.stringify(await kayit(havlu))})`);
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(kasa.stok(null, kavanoz) === 3, "sayılmayan bölümler olduğu gibi kalır");
import { yalnizBuAdres } from "../src/server/db/adres";
    await kasa.ozet();
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
    console.log("6. Mağazanın bölümleri (yetkili, 1280 px)");
import { yalnizBuAdres } from "../src/server/db/adres";
    await git(m.s, BOLUMLER);
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.waitForSelector("[data-depo-bolumu]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.fill("[data-yeni-bolum]", "Back corridor by the fitting rooms");
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.click("[data-bolum-ekle]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await bekle(async () => !!(await bolumNo(SUBE, "Back corridor by the fitting rooms")) && /Back corridor/.test(await metinOf(m.s, "main")), 15_000, "sayfada bölüm eklenmedi");
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.click(`[data-depo-bolumu='${kasaArkasi}'] [data-bolum-duzenle]`);
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.fill("[data-bolum-adi]", "Till");
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.click(`[data-depo-bolumu='${kasaArkasi}'] button[type='submit']`);
import { yalnizBuAdres } from "../src/server/db/adres";
    await bekle(async () => (await bolumNo(SUBE, "Till")) === kasaArkasi, 15_000, "sayfada ad değişmedi");
import { yalnizBuAdres } from "../src/server/db/adres";
    await bekle(async () => /Till/.test(await metinOf(m.s, `[data-depo-bolumu='${kasaArkasi}']`)), 15_000, "yeni ad sayfada görünmedi");
import { yalnizBuAdres } from "../src/server/db/adres";
    await duzen(m.s, "Mağazanın bölümleri 1280 px", "main");
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(m.s, "6-bolumler-1280-acik-en");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await ozellikOf(m.s, `[data-bolumu-say='${koridor}']`, "href"))?.startsWith(`${SAYIM}/yeni?`) === true, "Bu bölümü say, sayım açmaya gider");
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.click(`[data-bolumu-say='${koridor}']`);
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.waitForSelector(`[data-sayilacak-bolum='${koridor}']:checked`, { timeout: SURE });
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await m.s.$$("[data-sayilacak-bolum]:checked")).length === 1, "yalnız o bölüm işaretli gelir");
import { yalnizBuAdres } from "../src/server/db/adres";
    const dar = await oturumlu(v.mudur, telefon(320));
import { yalnizBuAdres } from "../src/server/db/adres";
    await git(dar.s, BOLUMLER);
import { yalnizBuAdres } from "../src/server/db/adres";
    await duzen(dar.s, "Mağazanın bölümleri 320 px", "main");
import { yalnizBuAdres } from "../src/server/db/adres";
    await ulasilir(dar.s, "Mağazanın bölümleri 320 px", "main");
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(dar.s, "6-bolumler-320-acik-en");
import { yalnizBuAdres } from "../src/server/db/adres";
    // El terminali ad kutusuna yazar: kod çıkar, yazılan kalır, neden yazar
import { yalnizBuAdres } from "../src/server/db/adres";
    await dar.s.fill("[data-yeni-bolum]", "Shelf");
import { yalnizBuAdres } from "../src/server/db/adres";
    await dar.s.keyboard.type(kodOf(1), { delay: 4 });
import { yalnizBuAdres } from "../src/server/db/adres";
    await dar.s.keyboard.press("Enter");
import { yalnizBuAdres } from "../src/server/db/adres";
    await bekle(async () => /was not added to the name/.test(await metinOf(dar.s, "main")), 15_000, "bölümler sayfasında okutma söylenmedi");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await dar.s.inputValue("[data-yeni-bolum]")) === "Shelf" && (await sql`SELECT 1 FROM magaza_depo_bolumleri WHERE branch_id = ${SUBE} AND ad LIKE '%628%'`).length === 0, "bölümler sayfasında okutulan kod ada girmez, yazılan kalır");
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(dar.s, "6-okutma-ada-girmez-320-acik-en");
import { yalnizBuAdres } from "../src/server/db/adres";
    for (const w of [360, 390]) {
import { yalnizBuAdres } from "../src/server/db/adres";
      const orta = await oturumlu(v.mudur, telefon(w));
import { yalnizBuAdres } from "../src/server/db/adres";
      await git(orta.s, BOLUMLER);
import { yalnizBuAdres } from "../src/server/db/adres";
      await ulasilir(orta.s, `Mağazanın bölümleri ${w} px`, "main");
import { yalnizBuAdres } from "../src/server/db/adres";
      await ekran(orta.s, `6-bolumler-${w}-acik-en`);
import { yalnizBuAdres } from "../src/server/db/adres";
      await orta.baglam.close();
import { yalnizBuAdres } from "../src/server/db/adres";
    }
import { yalnizBuAdres } from "../src/server/db/adres";
    await git(dar.s, `${SAYIM}/${ikinci}`);
import { yalnizBuAdres } from "../src/server/db/adres";
    await duzen(dar.s, "Uygulanan sayım 320 px", "main");
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(dar.s, "6-uygulanan-320-acik-en");
import { yalnizBuAdres } from "../src/server/db/adres";
    await dar.baglam.close();
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
    console.log("7. Yakında tam sayılmış mağaza");
import { yalnizBuAdres } from "../src/server/db/adres";
    const tam = (await b.belgeAc(v.mudur, SUBE, { tur: "sayim", kapsam: "tam" }, db)).id;
import { yalnizBuAdres } from "../src/server/db/adres";
    const an = new Date().toISOString();
import { yalnizBuAdres } from "../src/server/db/adres";
    await b.okutmalariYaz(v.mudur, tam, { cihaz: "telefon-wanjiru-1", cihazAdi: "Zebra 2", gonderim: an, olaylar: [{ id: randomUUID(), zaman: an, adet: 7, urunId: havlu, bolumId: koridor }, { id: randomUUID(), zaman: an, adet: 3, urunId: kavanoz, bolumId: koridor }] }, db);
import { yalnizBuAdres } from "../src/server/db/adres";
    await b.sayimiBitir(v.mudur, tam, db);
import { yalnizBuAdres } from "../src/server/db/adres";
    await kasa.sonuc(tam);
import { yalnizBuAdres } from "../src/server/db/adres";
    await sql`UPDATE magaza_stok_belgeleri SET durum = 'onaylandi', onaylandi_at = now() WHERE id = ${tam}`;
import { yalnizBuAdres } from "../src/server/db/adres";
    await kasa.uygula(tam);
import { yalnizBuAdres } from "../src/server/db/adres";
    await git(m.s, `${SAYIM}/yeni`);
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(!(await varMi(m.s, "[data-son-tam-sayim]")), "bölüm sayımında uyarı yok");
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.click("[data-kapsam-secenegi='tam'] input");
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.waitForSelector(`[data-son-tam-sayim='${tam}']`);
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(/a new full count replaces it, the two are not added up/.test(await metinOf(m.s, "[data-son-tam-sayim]")), "yeni tam sayım öncekinin yerine geçer");
import { yalnizBuAdres } from "../src/server/db/adres";
    await duzen(m.s, "Tam sayım uyarısı 1280 px", "main form");
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(m.s, "7-tam-uyarisi-1280-acik-en");
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.click("[data-bolum-sayimina]");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(await m.s.isChecked("[data-kapsam-secenegi='bolum'] input"), "uyarının düğmesi bölüm sayımına geçirir");
import { yalnizBuAdres } from "../src/server/db/adres";
    // Yazılıp "Ekle ve seç"e basılmamış ad sayım açılırken kaybolmaz
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.click("[data-yeni-bolum-ac]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.fill("[data-bolumun-adi]", "Mirror wall");
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.click("main form button[type='submit']");
import { yalnizBuAdres } from "../src/server/db/adres";
    await m.s.waitForURL(/\/sayim\/\d+$/, { timeout: SURE });
import { yalnizBuAdres } from "../src/server/db/adres";
    await hazir(m.s);
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(!!(await bolumNo(SUBE, "Mirror wall")) && /Mirror wall/.test(await simdikiBolum(m.s)), "yazılıp eklenmemiş ad sayım açılırken eklenir ve sayılır");
import { yalnizBuAdres } from "../src/server/db/adres";
    await b.belgeyiIptalEt(v.mudur, belgeNo(m.s), "Deneme", db);
import { yalnizBuAdres } from "../src/server/db/adres";

import { yalnizBuAdres } from "../src/server/db/adres";
    console.log("8. Türkçe mağaza, koyu görünüm (320 px ve 1280 px)");
import { yalnizBuAdres } from "../src/server/db/adres";
    const t = await oturumlu(v.tr, telefon(320, { colorScheme: "dark", locale: "tr-TR" }));
import { yalnizBuAdres } from "../src/server/db/adres";
    await git(t.s, `${SAYIM}/yeni`);
import { yalnizBuAdres } from "../src/server/db/adres";
    await t.s.click("[data-kapsam-secenegi='bolum'] input");
import { yalnizBuAdres } from "../src/server/db/adres";
    await t.s.waitForSelector("[data-raf-notu-onerileri] button");
import { yalnizBuAdres } from "../src/server/db/adres";
    await duzen(t.s, "Bölümü olmayan mağaza (Türkçe) 320 px", "main form", true);
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(t.s, "8-ilk-bolum-320-koyu-tr");
import { yalnizBuAdres } from "../src/server/db/adres";
    await t.s.click("[data-raf-notu-onerileri] button");
import { yalnizBuAdres } from "../src/server/db/adres";
    await t.s.waitForSelector("[data-sayilacak-bolum]:checked", { timeout: SURE });
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(!!(await bolumNo(SUBE_TR, "Kapı yanı raf")), "öneriye basınca bölüm açılır ve seçilir");
import { yalnizBuAdres } from "../src/server/db/adres";
    await t.s.click("main form button[type='submit']");
import { yalnizBuAdres } from "../src/server/db/adres";
    await t.s.waitForURL(/\/sayim\/\d+$/, { timeout: SURE });
import { yalnizBuAdres } from "../src/server/db/adres";
    const tr = belgeNo(t.s);
import { yalnizBuAdres } from "../src/server/db/adres";
    await hazir(t.s);
import { yalnizBuAdres } from "../src/server/db/adres";
    await okut(t.s, kodOf(0), 6);
import { yalnizBuAdres } from "../src/server/db/adres";
    await t.s.click("[data-bolum-secici]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await t.s.waitForSelector("dialog[open] [data-bolum-listesi]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await duzen(t.s, "Bölüm listesi (Türkçe) 320 px", "dialog[open]", true);
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(t.s, "8-bolum-listesi-320-koyu-tr", false);
import { yalnizBuAdres } from "../src/server/db/adres";
    await t.s.click("dialog[open] [data-yeni-bolum-ac]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await t.s.fill("dialog[open] [data-bolumun-adi]", "KAPI YANI RAF");
import { yalnizBuAdres } from "../src/server/db/adres";
    await t.s.click("dialog[open] [data-ekle-ve-sec]");
import { yalnizBuAdres } from "../src/server/db/adres";
    await bekle(async () => !(await varMi(t.s, "dialog[open]")), 15_000, "var olan ad seçilmedi");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle((await sql`SELECT 1 FROM magaza_depo_bolumleri WHERE branch_id = ${SUBE_TR}`).length === 1, "büyük harfle yazılan ad aynı bölümdür");
import { yalnizBuAdres } from "../src/server/db/adres";
    await bosKuyruk(t.s);
import { yalnizBuAdres } from "../src/server/db/adres";
    const tm = await oturumlu(v.tr, { ...BILGISAYAR, colorScheme: "dark", locale: "tr-TR" });
import { yalnizBuAdres } from "../src/server/db/adres";
    await bitirVeOnayla(t.s, tm.s, kasaTr, tr, []);
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(!/Bölümsüz/.test(await metinOf(tm.s, "[data-bolum-onay-paneli]")), "Türkçe onayda \"Bölümsüz\" yazmaz");
import { yalnizBuAdres } from "../src/server/db/adres";
    await duzen(tm.s, "Onay (Türkçe) 1280 px", "[data-bolum-onay-paneli]", true);
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(tm.s, "8-onay-1280-koyu-tr");
import { yalnizBuAdres } from "../src/server/db/adres";
    await git(t.s, `${SAYIM}/${tr}`);
import { yalnizBuAdres } from "../src/server/db/adres";
    await t.s.waitForSelector("[data-bolum-onay-paneli]", { timeout: SURE });
import { yalnizBuAdres } from "../src/server/db/adres";
    await duzen(t.s, "Onay (Türkçe) 320 px", "[data-bolum-onay-paneli]", true);
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(t.s, "8-onay-320-koyu-tr");
import { yalnizBuAdres } from "../src/server/db/adres";
    if (await varMi(tm.s, "[data-yanit='birak']")) await tm.s.click("[data-yanit='birak']");
import { yalnizBuAdres } from "../src/server/db/adres";
    await uygula(tm.s, kasaTr, tr);
import { yalnizBuAdres } from "../src/server/db/adres";
    kasaTr.oyna(null, v.urunTr, Date.now(), -1);
import { yalnizBuAdres } from "../src/server/db/adres";
    await kasaTr.ozet();
import { yalnizBuAdres } from "../src/server/db/adres";
    await git(t.s, OZET);
import { yalnizBuAdres } from "../src/server/db/adres";
    await duzen(t.s, "Stok özeti (Türkçe) 320 px", "[data-stok-ozeti]", true);
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(!/Bölümsüz/.test(await metinOf(t.s, "[data-stok-ozeti]")), "Türkçe özette \"Bölümsüz\" yazmaz");
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(t.s, "8-stok-ozeti-320-koyu-tr");
import { yalnizBuAdres } from "../src/server/db/adres";
    await git(tm.s, BOLUMLER);
import { yalnizBuAdres } from "../src/server/db/adres";
    await duzen(tm.s, "Mağazanın bölümleri (Türkçe) 1280 px", "main", true);
import { yalnizBuAdres } from "../src/server/db/adres";
    const raf = await bolumNo(SUBE_TR, "Kapı yanı raf");
import { yalnizBuAdres } from "../src/server/db/adres";
    await tm.s.click(`[data-depo-bolumu='${raf}'] [data-bolum-arsiv='arsivle']`);
import { yalnizBuAdres } from "../src/server/db/adres";
    await tm.s.waitForSelector("dialog[open]");
import { yalnizBuAdres } from "../src/server/db/adres";
    denetle(/henüz bir bölümde sayılmadı|Stok değişmez/.test(await metinOf(tm.s, "dialog[open]")), "arşivlemeden önce ne olacağı yazar");
import { yalnizBuAdres } from "../src/server/db/adres";
    await ekran(tm.s, "8-arsiv-sorusu-1280-koyu-tr", false);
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
