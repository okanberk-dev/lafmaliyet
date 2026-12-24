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
 * 6. Müdür stok çıkışında bölüm seçmeden okutur: Tamamla penceresi "Which section did you take it from?" sorar, yanıt yazılır.
 * 7. Depo sayımı: personel tek bölümde sayar; ekranda uyarı, bitişte okutulmayan bölümün yalnız adı. Kasanın farkından sonra müdür
 *    sıfırlanacak bölümü adediyle görür, kutuyu işaretlemeden onaylayamaz; uygulanınca dağılım sayılandır.
 * 8. Türkçe mağazada (320 px) aynı ekranlar Türkçe; bölümü olmayan depoda okutma ekranında ve kamerada bölüm düğmesi yok.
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

import { sahteKamera } from "./sahte-kamera";
import { isLocalDbUrl } from "./test-db";

const root = process.cwd();
const yukle = createRequire(join(root, "package.json"));
const DB_URL = process.env.E2E_DATABASE_URL?.trim();
const PORT = Number(process.env.E2E_PORT ?? 3931);
const BASE = `http://localhost:${PORT}`;
const EKRAN = process.env.E2E_EKRAN?.trim() || null;
const SUBE = "e2e-bolum";
const SUBE_TR = "e2e-bolum-tr";
const KASA = "KASA-e2e-bolum";
const EPOSTALAR = ["e2e-bolum-mudur@ornek.test", "e2e-bolum-personel@ornek.test", "e2e-bolum-tr@ornek.test"];
const DEPOLAR = "/panel/magaza/depolar";
const MK = "/panel/magaza/mal-kabul";
const CIKIS = "/panel/magaza/stok-cikisi";
const SAYIM = "/panel/magaza/sayim";

interface Oge {
  boundingBox(): Promise<{ width: number; height: number } | null>;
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
  fill(s: string, v: string): Promise<void>;
  selectOption(s: string, v: string): Promise<unknown>;
  keyboard: { type(t: string, o?: { delay?: number }): Promise<void>; press(k: string): Promise<void> };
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
  return {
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
  if (!DB_URL || !isLocalDbUrl(DB_URL)) {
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
  Object.assign(process.env, { AUTH_SECRET, NODE_ENV: "production", DATABASE_URL: DB_URL });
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
    sunucu = sunucuyuAc({ DATABASE_URL: DB_URL, AUTH_SECRET, ADMIN_2FA_OPTIONAL: "1" });
    await bekle(async () => (await fetch(`${BASE}/giris`, { redirect: "manual" })).status < 500, 60_000, "sunucu açılmadı");
    console.log(`Sunucu ${BASE}, Chromium ${tarayici.version()}`);

    console.log("1. Bölümleri yaz (müdür, 1280 px)");
    const m = await oturumlu(v.mudur, BILGISAYAR);
    await m.s.goto(`${BASE}${DEPOLAR}`, { waitUntil: "networkidle" });
    denetle(/Sections \(0\)/.test(await metinOf(m.s, "[data-depo-bolumleri]")), "Depolar'da bağlantı: Sections (0)");
    await m.s.click("[data-depo-bolumleri]");
    await m.s.waitForURL(new RegExp(`${DEPOLAR}/${v.depo}$`));
    await m.s.waitForSelector("[data-yeni-bolum]");
    await m.s.click("[data-yeni-bolum]");
    for (const [i, ad] of ["Shelf A10", "Shelf A2", "Shelf B1"].entries()) {
      await m.s.keyboard.type(ad);
      await m.s.keyboard.press("Enter");
      await m.s.waitForFunction((n) => document.querySelectorAll("[data-depo-bolumu]").length === n, i + 1, { timeout: 15_000 });
    }
    const adlar = await m.s.evaluate(() => [...document.querySelectorAll("[data-depo-bolumu] span:first-child")].map((x) => x.textContent));
    denetle(ayni(adlar, ["Shelf A2", "Shelf A10", "Shelf B1"]), `üç ad Enter ile art arda, sayıya göre sıralı (${adlar.join(", ")})`);
    await m.s.keyboard.type("shelf a2");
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
    await m.s.click(`[data-bolum-yanit-secenegi='${a10}']`);
    await m.s.waitForSelector("[data-bolum-yaniti]", { timeout: 15_000 });
    await m.s.click("[data-tamamla-onay]");
    await bekle(async () => (await sql`SELECT 1 FROM magaza_stok_belgeleri WHERE id = ${cikis} AND durum = 'onaylandi'`).length === 1, 15_000, "çıkış tamamlanmadı");
    await uygula(v.depo, cikis);
    denetle(ayni(await defter(v.urun[0]), { "Shelf A10": 1, "Shelf A2": 1 }), "yanıtlanan bölümden düştü");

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
    denetle(!(await kapali()), "işaretlenince açılır");
    await m.s.click("[data-onayla]");
    await m.s.click("[data-onay-onay]");
    await bekle(async () => (await sql`SELECT 1 FROM magaza_stok_belgeleri WHERE id = ${say} AND durum = 'onaylandi'`).length === 1, 15_000, "sayım onaylanmadı");
    await uygula(v.depo, say);
    denetle(ayni(await defter(v.urun[0]), { "Shelf A2": 5 }), "sayılan ürünün bölümleri sayılandır");
    denetle(ayni(await defter(v.urun[1]), { "Shelf A10": 1 }), "sayılmayan ürünün bölümü değişmedi");

    console.log("8. Türkçe mağaza, bölümü olmayan depo (320 px)");
    const t = await oturumlu(v.tr, TELEFON);
    await t.s.goto(`${BASE}${DEPOLAR}/${v.depoTr}`, { waitUntil: "networkidle" });
    denetle(/Henüz bölüm yok/.test(await metinOf(t.s, "main")), "boş ekran Türkçe");
    await t.s.click("[data-yeni-bolum]");
    await t.s.keyboard.type("Raf Ş1");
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
    denetle(!(await varMi(t.s, "[data-bolum-secici]")), "bölümü olmayan depoda seçici yok");
    await t.s.click("[data-kamera-dugmesi]");
    await t.s.waitForSelector("[data-kamera-penceresi][data-durum='canli']", { timeout: 30_000 });
    denetle(!(await varMi(t.s, "[data-kamera-secim]")), "bölümü olmayan depoda kamerada düğme yok");
    // Başka mağazanın deposu yok sayılır
    await t.s.goto(`${BASE}${DEPOLAR}/${v.depo}`, { waitUntil: "networkidle" });
    denetle(!(await varMi(t.s, "[data-bolum-ekle-formu]")) && !/Shelf/.test(await metinOf(t.s, "main")), "başka mağazanın deposu açılmaz");
    for (const x of [m, p, t]) await x.baglam.close();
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
