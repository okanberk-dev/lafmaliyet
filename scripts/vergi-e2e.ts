/**
 * Sade Vergi ekranının ve Ayarlar › Şirket tipi'nin gerçek tarayıcı denemesi (14 Aralık 2026; docs/VERGI.md). Panelin
 * derlenmiş hali (`next start`) kendi portunda ve kendi veritabanında açılır; Chromium (Playwright) yönetici ve müdürle:
 *
 * 1. Şirket tipi seçilmemiş (1280 px): beş kart çizilir; seçim kutusu en üstte; kâr ve geçici vergi kartı rakamsız
 *    ("Şirket tipini seçin"), KDV ve maaş kartı rakamlı; kenar çubuğunda Kâr & ödemeler › Vergi. Denemenin yurt dışı
 *    sabit gideri (ayda 10.000 ₺ reklam, iki ay önceden beri): KDV kartında "Yurt dışı hizmetin KDV'si" ve KDV-2 satırı,
 *    takvimde KDV-2; satırın "Ödemeler'e ekle"si Ödemeler'de ekleme formunu KDV-2 şablonuyla açar. Vergi'nin öbür bağlantı
 *    şablonları (yıllık gelir vergisi 1. ve 2. taksit) da adresle açılır.
 * 2. Telefonda (320 px) aynı ekran; Vergi'deki kutudan Şahıs seçilip kaydedilir: kutu kalkar, kâr ve geçici vergi kartları
 *    rakamla gelir, ortaklık notu görünür; kayıt veritabanında, bordronun alanları korunmuş.
 * 3. Ayarlar › Şirket tipi (768 px, #sirket çapasıyla açılır): Limited, "ilk kez kuruldu", gelecek yıl reddedilir (uyarı,
 *    Kaydet kapalı), bu yıl kaydedilir; kâr kartında asgari kurumlar vergisi "Muaf".
 * 4. Vergi limitedle (768 ve 1280 px); ⌘K çapası (#gecici) kartı işaretler; eski alt adres Vergi'ye yönlenir.
 * 5. Müdür Vergi'yi ve Ayarlar'ı açamaz (Bugün'e döner), menüsünde Vergi yok.
 * 6. Düzen: 320, 768 ve 1280 px'te yatay taşma yok; dokunmatikte (320, 768) hedefler en az 44 px; kart satırlarının dl
 *    yapısı axe'in "definition-list" ve "dlitem" kurallarına uyar (axe-core bulunursa).
 *
 *   createdb lm_vergi_e2e
 *   DATABASE_URL=postgres://localhost/lm_vergi_e2e npm run build        # göçler ve başlangıç verisi (yerel)
 *   E2E_DATABASE_URL=postgres://localhost/lm_vergi_e2e npx tsx scripts/vergi-e2e.ts
 *   dropdb lm_vergi_e2e
 *
 * Seçenekler (ortam): E2E_PORT (3921), E2E_EKRAN (ekran görüntülerinin klasörü; verilmezse alınmaz). Playwright ve
 * axe-core panelin bağımlılığı değil: projede yoksa NODE_PATH'teki kurulum kullanılır (axe-core yoksa o denetim atlanır).
 * Saf kurallar tests/vergi-sade.test.ts, eylem ve veri tests/vergi-sade-db.test.ts.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import postgres from "postgres";

import { yalnizBuAdres } from "../src/server/db/adres";
import { isLocalDbUrl } from "./test-db";

const root = process.cwd();
const yukle = createRequire(join(root, "package.json"));

const DB_URL = process.env.E2E_DATABASE_URL?.trim();
const PORT = Number(process.env.E2E_PORT ?? 3921);
const BASE = `http://localhost:${PORT}`;
const EKRAN = process.env.E2E_EKRAN?.trim() || null;
const VERGI = "/panel/vergi";
const AYAR_ANAHTARI = "tax.settings";
const EPOSTALAR = ["e2e-vergi-yonetici@ornek.test", "e2e-vergi-mudur@ornek.test"];
/** Denemenin yurt dışı sabit gideri (doğrudan yurt dışına reklam; işletme geneli) */
const YURT_DISI = "E2E vergi yurt dışı reklam";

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
  addScriptTag(o: { path: string }): Promise<unknown>;
  /** Dokunmatik bağlamda dokunuş (telefondaki gibi) */
  tap(s: string, o?: Record<string, unknown>): Promise<void>;
  fill(s: string, v: string): Promise<void>;
  screenshot(o: Record<string, unknown>): Promise<unknown>;
  on(olay: "pageerror", f: (e: Error) => void): void;
  $$(s: string): Promise<Oge[]>;
  close(): Promise<void>;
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

// ── Yardımcılar ────────────────────────────────────────────────────────────────────────────────────────────────────

const hatalar: string[] = [];
function denetle(kosul: unknown, metin: string): void {
  if (kosul) console.log(`  ✓ ${metin}`);
  else {
    console.log(`  ✗ ${metin}`);
    hatalar.push(metin);
  }
}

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
  role: "admin" | "manager";
  sv: number;
}

/** Bugünden `fark` ay önceki ya da sonraki ay ("YYYY-MM") */
function ayOf(fark: number): string {
  const d = new Date();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + fark);
  return d.toISOString().slice(0, 7);
}

/**
 * Deneme kişileri ve yurt dışı sabit gideri (iki ay önceden beri ayda 10.000 ₺; KDV oranı boş: genel bölümün %20'si);
 * şirket tipinin üç alanı silinir (bordronun alanları ve öbür anahtarlar kalır)
 */
async function hazirla(sql: postgres.Sql): Promise<{ yonetici: Kisi; mudur: Kisi; ayarOnce: Record<string, unknown> }> {
  await sql`DELETE FROM users WHERE email IN ${sql(EPOSTALAR)}`;
  await sql`DELETE FROM fixed_expenses WHERE name = ${YURT_DISI}`;
  await sql`INSERT INTO fixed_expenses (name, section, period, amount, start_month, tax_withholding, branch_id)
            VALUES (${YURT_DISI}, 'genel', 'aylik', 10000, ${ayOf(-2)}, 'internet_reklam_yurtdisi', NULL)`;
  // Bordronun bir alanı (korunduğu denensin): kayıt yoksa açılır, varsa yalnız bu alan eklenir
  await sql`INSERT INTO integration_state (key, value) VALUES (${AYAR_ANAHTARI}, ${sql.json({ periodStart: "2026-06-25" })})
            ON CONFLICT (key) DO UPDATE SET value = (integration_state.value - 'companyType' - 'firstActivity' - 'foundedYear') || jsonb_build_object('periodStart', '2026-06-25')`;
  const [ayar] = await sql<{ value: Record<string, unknown> }[]>`SELECT value FROM integration_state WHERE key = ${AYAR_ANAHTARI}`;
  const [sube] = await sql<{ id: string }[]>`SELECT id FROM branches WHERE active AND currency = 'TRY' AND kind = 'fiziksel' ORDER BY sort_order LIMIT 1`;
  const kisi = async (name: string, email: string, role: Kisi["role"], branchId: string | null): Promise<Kisi> => {
    const [r] = await sql<{ id: number; session_version: number }[]>`
      INSERT INTO users (name, email, role, branch_id, password_hash) VALUES (${name}, ${email}, ${role}, ${branchId}, 'x') RETURNING id, session_version`;
    return { id: r.id, name, role, sv: r.session_version };
  };
  const yonetici = await kisi("Deneme Yönetici", EPOSTALAR[0], "admin", null);
  const mudur = await kisi("Deneme Müdür", EPOSTALAR[1], "manager", sube?.id ?? null);
  return { yonetici, mudur, ayarOnce: ayar.value };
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

const DOKUNMATIK = (w: number, h: number) => ({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "tr-TR" });
const BILGISAYAR = { viewport: { width: 1280, height: 900 }, locale: "tr-TR" };

async function oturumlu(tarayici: Tarayici, imzala: (k: Kisi) => Promise<string>, cerez: string, k: Kisi, o: Record<string, unknown>): Promise<{ baglam: Baglam; sayfa: Sayfa }> {
  const baglam = await tarayici.newContext(o);
  const guvenli = cerez.startsWith("__Host-");
  await baglam.addCookies([{ name: cerez, value: await imzala(k), url: guvenli ? BASE.replace(/^http:/, "https:") : BASE, httpOnly: true, secure: guvenli, sameSite: "Lax" }]);
  const sayfa = await baglam.newPage();
  sayfa.on("pageerror", (e) => hatalar.push(`sayfa hatası (${k.name}): ${e.message}`));
  return { baglam, sayfa };
}

/** Yatay taşma yok; ekranın içindeki görünür hedefler en az 44 px (dokunmatikte) */
async function duzen(sayfa: Sayfa, ad: string, alan: string[], dokunmatik = true): Promise<void> {
  const d = await sayfa.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  denetle(d.sw <= d.cw, `${ad}: yatay taşma yok (${d.sw} / ${d.cw} px)`);
  if (!dokunmatik) return;
  const kucuk: string[] = [];
  // 44 px kuralı dokunmatik işaretçide (pointer: coarse): ölçmeden önce kaba işaretçi beklenir, gelmezse ölçüm yine
  // yapılır ve işaretçinin durumu satıra yazılır (tam sayfa görüntüsünün etkisi için `ekran`)
  await sayfa.waitForFunction(() => matchMedia("(pointer: coarse)").matches, undefined, { timeout: 3_000 }).catch(() => {});
  const hedef = alan.flatMap((a) => [`${a} button`, `${a} a`, `${a} summary`, `${a} input:not([type=hidden]):not([type=radio])`, `${a} label:has(input[type=radio])`]).join(", ");
  for (const o of await sayfa.$$(hedef)) {
    if (!(await o.isVisible())) continue;
    const k = await o.boundingBox();
    if (k && k.width > 0 && (k.height < 43.5 || k.width < 43.5)) kucuk.push(`${await o.evaluate((e) => e.getAttribute("aria-label") ?? e.textContent?.trim().slice(0, 24) ?? e.tagName)} ${Math.round(k.width)}x${Math.round(k.height)}`);
  }
  const kaba = await sayfa.evaluate(() => `${matchMedia("(pointer: coarse)").matches}/${matchMedia("(any-pointer: coarse)").matches}`);
  denetle(kucuk.length === 0, `${ad}: dokunmatik hedefler en az 44 px [coarse ${kaba}]${kucuk.length ? ` (küçük: ${kucuk.join(", ")})` : ""}`);
}

/**
 * Tam sayfa görüntüsü. Chromium'da tam sayfa görüntüsünden sonra dokunmatik öykünmenin işaretçisi (pointer: coarse) sayfa
 * yeniden yüklenene kadar ince kalır (öykünmeyi yeniden vermek de düzeltmedi): dokunmatik sayfada görüntü, o sayfadaki son
 * 44 px ölçümünden sonra alınır; ölçüm sürecekse görüntü aynı adresin ayrı bir sayfasında alınır (`ekranAyri`)
 */
async function ekran(sayfa: Sayfa, ad: string): Promise<void> {
  if (!EKRAN) return;
  await sayfa.screenshot({ path: join(EKRAN, `${ad}.png`), fullPage: true });
}

/** Adresle yeniden kurulabilen durumun görüntüsü, aynı oturumun ayrı sayfasında (ölçümü süren sayfa etkilenmez) */
async function ekranAyri(baglam: Baglam, yol: string, ad: string): Promise<void> {
  if (!EKRAN) return;
  const s = await baglam.newPage();
  await s.goto(`${BASE}${yol}`, { waitUntil: "networkidle" });
  await s.waitForSelector("[data-vergi-ekrani]", { timeout: 30_000 });
  await ekran(s, ad);
  await s.close();
}

const metinOf = (sayfa: Sayfa, s: string) => sayfa.evaluate((x) => document.querySelector(x)?.textContent ?? "", s);

/** Ödemeler'in ekleme formu açıldı mı: açık pencerede başlık alanı şablonun başlığıyla, pencerenin adı şablonun adıyla */
async function formuBekle(sayfa: Sayfa, baslik: string, ad: string, ne: string): Promise<void> {
  const acildi = await sayfa
    .waitForFunction((b) => (document.querySelector("dialog[open] input[id$='-title']") as HTMLInputElement | null)?.value === b, baslik, { timeout: 20_000 })
    .then(() => true)
    .catch(() => false);
  const pencere = await metinOf(sayfa, "dialog[open]");
  denetle(acildi && pencere.includes(ad), `${ne}: ekleme formu şablonla açılır ("${baslik}")`);
}

/** Kart satırlarının dl yapısı axe'in "definition-list" ve "dlitem" kurallarına uyar; axe-core yoksa atlanır */
async function dlYapisi(sayfa: Sayfa, ad: string): Promise<void> {
  let yol: string | null = null;
  for (const kok of [root, process.env.NODE_PATH ?? ""]) {
    try {
      yol = createRequire(join(kok || "/nonexistent", "x.js")).resolve("axe-core/axe.min.js");
      break;
    } catch {
      // sonraki yer
    }
  }
  if (!yol) return void console.log(`  - ${ad}: axe-core bulunamadı, dl denetimi atlandı`);
  await sayfa.addScriptTag({ path: yol });
  const ihlal = await sayfa.evaluate(async () => {
    const axe = (window as unknown as { axe: { run(c: Element, o: unknown): Promise<{ violations: { id: string; nodes: unknown[] }[] }> } }).axe;
    const r = await axe.run(document.querySelector("[data-vergi-ekrani]")!, { runOnly: ["definition-list", "dlitem"] });
    return r.violations.map((v) => `${v.id} (${v.nodes.length})`);
  });
  denetle(ihlal.length === 0, `${ad}: kart satırlarının dl yapısı geçerli (axe)${ihlal.length ? `: ${ihlal.join(", ")}` : ""}`);
}
const varMi = (sayfa: Sayfa, s: string) => sayfa.evaluate((x) => document.querySelector(x) !== null, s);
/** Kartın rakamı (`data-tutar`) çizildi mi */
const rakamli = (sayfa: Sayfa, kart: string) => varMi(sayfa, `[data-vergi-karti="${kart}"] [data-tutar]`);

async function vergiyiAc(sayfa: Sayfa, ek = ""): Promise<void> {
  await sayfa.goto(`${BASE}${VERGI}${ek}`, { waitUntil: "networkidle" });
  await sayfa.waitForSelector("[data-vergi-ekrani]", { timeout: 30_000 });
}

async function main() {
  if (!DB_URL) {
    console.error("E2E_DATABASE_URL tanımlı değil (bu bilgisayardaki, göçleri uygulanmış bir veritabanı).");
    process.exit(2);
  }
  if (!isLocalDbUrl(DB_URL)) {
    console.error("E2E_DATABASE_URL bu bilgisayardaki bir Postgres olmalı: deneme kişileri ve şirket tipi yazar.");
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
  Object.assign(process.env, { AUTH_SECRET, NODE_ENV: "production", ...yalnizBuAdres(DB_URL) });
  const req = createRequire(join(root, "scripts/x.js"));
  const sOnly = req.resolve("server-only");
  req.cache[sOnly] = { id: sOnly, filename: sOnly, loaded: true, exports: {} } as unknown as NodeJS.Module;
  const session = (await import("../src/server/auth/session")) as typeof import("../src/server/auth/session");
  const imzala = (k: Kisi) => session.signSession({ sub: String(k.id), name: k.name, role: k.role, sv: k.sv });

  const sql = postgres(DB_URL, { max: 2, onnotice: () => {} });
  const env = { ...yalnizBuAdres(DB_URL), AUTH_SECRET, ADMIN_2FA_OPTIONAL: "1" };
  let sunucu: ChildProcess | null = null;
  const tarayici = await pw.chromium.launch();
  const ayarOku = async () => (await sql<{ value: Record<string, unknown> }[]>`SELECT value FROM integration_state WHERE key = ${AYAR_ANAHTARI}`)[0]?.value ?? {};
  const EKRAN_ALANI = ["[data-vergi-ekrani]"];

  try {
    console.log("Veri: yönetici, müdür, yurt dışı sabit gider; şirket tipi silindi");
    const { yonetici, mudur, ayarOnce } = await hazirla(sql);
    denetle(!("companyType" in ayarOnce), "başlangıçta şirket tipi yok");
    sunucu = sunucuyuAc(env);
    await bekle(async () => (await fetch(`${BASE}/giris`, { redirect: "manual" })).status < 500, 60_000, "sunucu açılmadı");
    console.log(`Sunucu ${BASE}, Chromium ${tarayici.version()}`);

    // 1. Seçilmemiş, 1280 px
    console.log("1. Şirket tipi seçilmemiş (1280 px)");
    const b = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, yonetici, BILGISAYAR);
    await vergiyiAc(b.sayfa);
    const kartlar = await b.sayfa.evaluate(() => [...document.querySelectorAll("[data-vergi-karti]")].map((x) => x.getAttribute("data-vergi-karti")));
    denetle(JSON.stringify(kartlar) === JSON.stringify(["kdv", "kar", "gecici", "maas", "takvim"]) && (await varMi(b.sayfa, "#takvim")), `beş kart: ${JSON.stringify(kartlar)}`);
    denetle(await varMi(b.sayfa, "#sirket-sec"), "seçim kutusu en üstte");
    denetle(!(await rakamli(b.sayfa, "kar")) && !(await rakamli(b.sayfa, "gecici")), "kâr ve geçici vergi kartı rakamsız");
    denetle(/Şirket tipini seçin/.test(await metinOf(b.sayfa, '[data-vergi-karti="kar"]')), "kâr kartı 'Şirket tipini seçin' der");
    denetle(await rakamli(b.sayfa, "kdv"), "KDV kartı tipten bağımsız rakamlı");
    const maas = await metinOf(b.sayfa, '[data-vergi-karti="maas"]');
    denetle(/muhasebecinize sorun/.test(maas), "SGK'nın doğrulanamayan günü yazılmaz ('muhasebecinize sorun')");
    const notlar = await b.sayfa.evaluate(() => document.querySelectorAll("[data-vergi-ekrani] p").length > 0 && document.body.textContent!.includes("Tahmin; kesin rakam muhasebecinizde."));
    denetle(notlar, "kartların altında tahmin notu");
    denetle(/Firma geneli: Türk lirasıyla çalışan şubeler birlikte/.test(await b.sayfa.evaluate(() => document.querySelector("main")?.textContent ?? "")), "ekranın başında firma geneli notu");
    const menu = await b.sayfa.evaluate(() => [...document.querySelectorAll("nav a[href='/panel/vergi']")].length);
    denetle(menu > 0, "kenar çubuğunda Vergi bağlantısı");
    const takvim = await b.sayfa.evaluate(() => [...document.querySelectorAll("#takvim a")].map((a) => a.getAttribute("href") ?? ""));
    denetle(takvim.length > 0 && takvim.every((h) => h.startsWith("/panel/hatirlaticilar")), `takvim satırları Ödemeler'e bağlı (${takvim.length})`);
    denetle(!takvim.some((h) => /yeni=ozel/.test(h)), "hiçbir satır şablonsuz (boş) forma gitmez");
    const kdvKarti = await metinOf(b.sayfa, '[data-vergi-karti="kdv"]');
    denetle(/Yurt dışı hizmetin KDV'si/.test(kdvKarti) && /KDV-2 \((tevkifat ve )?yurt dışı hizmet\)/.test(kdvKarti), "yurt dışı sabit gider: KDV kartında indirim ve KDV-2 satırı");
    denetle(/KDV-2 beyanı ve ödemesi/.test(await metinOf(b.sayfa, "#takvim")), "takvimde KDV-2 satırı");
    await duzen(b.sayfa, "Vergi (seçilmemiş) 1280 px", EKRAN_ALANI, false);
    await ekran(b.sayfa, "vergi-secilmedi-1280");
    // KDV-2 satırının "Ödemeler'e ekle"si: Ödemeler'de ekleme formu KDV-2 şablonuyla dolu açılır
    await b.sayfa.click("#takvim a[href='/panel/hatirlaticilar?yeni=kdv2']");
    await b.sayfa.waitForURL(/\/panel\/hatirlaticilar\?yeni=kdv2/, { timeout: 30_000 });
    await formuBekle(b.sayfa, "KDV-2 beyannamesi ve ödemesi", "Yeni hatırlatıcı · KDV-2", "Ödemeler'e ekle (KDV-2)");
    await ekran(b.sayfa, "odemeler-kdv2-1280");
    for (const [key, baslik, etiket] of [
      ["gelir1", "Yıllık gelir vergisi beyanı ve 1. taksit", "Gelir vergisi 1. taksit"],
      ["gelir2", "Yıllık gelir vergisi 2. taksit", "Gelir vergisi 2. taksit"],
    ] as const) {
      await b.sayfa.goto(`${BASE}/panel/hatirlaticilar?yeni=${key}`, { waitUntil: "networkidle" });
      await formuBekle(b.sayfa, baslik, `Yeni hatırlatıcı · ${etiket}`, `?yeni=${key}`);
    }
    // Bağlamlar sırayla açılıp kapanır (her genişlik kendi oturumunda)
    await b.baglam.close();

    // 2. Telefon 320 px: Vergi'deki kutudan Şahıs
    console.log("2. Telefon (320 px): Vergi'den Şahıs");
    const t = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, yonetici, DOKUNMATIK(320, 640));
    await vergiyiAc(t.sayfa);
    await duzen(t.sayfa, "Vergi (seçilmemiş) 320 px", EKRAN_ALANI);
    await ekranAyri(t.baglam, VERGI, "vergi-secilmedi-320");
    const kapali = await t.sayfa.evaluate(() => [...document.querySelectorAll("#sirket-sec button")].find((x) => x.textContent?.trim() === "Kaydet")?.hasAttribute("disabled"));
    denetle(kapali === true, "seçim yokken Kaydet kapalı");
    await t.sayfa.tap("#sirket-sec label:has(input[value='sahis'])");
    await duzen(t.sayfa, "Vergi (Şahıs seçildi, kaydedilmedi) 320 px", EKRAN_ALANI);
    await t.sayfa.tap("#sirket-sec button:has-text('Kaydet')");
    await t.sayfa.waitForFunction(() => !document.querySelector("#sirket-sec"), undefined, { timeout: 20_000 });
    await t.sayfa.waitForSelector('[data-vergi-karti="kar"] [data-tutar]', { timeout: 20_000 });
    denetle((await rakamli(t.sayfa, "kar")) && (await rakamli(t.sayfa, "gecici")), "kaydedince kâr ve geçici vergi rakamlı");
    const ust = await t.sayfa.evaluate(() => document.querySelector("[data-vergi-ekrani]")?.textContent ?? "");
    denetle(/Şirket tipi: Şahıs şirketi/.test(ust), "ekranın başında 'Şirket tipi: Şahıs şirketi'");
    denetle(/Ortaklıkta kâr ortaklara/.test(await metinOf(t.sayfa, '[data-vergi-karti="kar"]')), "şahısta ortaklık notu");
    denetle(/%15/.test(await metinOf(t.sayfa, '[data-vergi-karti="gecici"]')), "şahsın geçici vergisi %15'le");
    const ayar1 = await ayarOku();
    denetle(ayar1.companyType === "sahis" && ayar1.periodStart === "2026-06-25", `kayıt: şahıs, bordronun alanı korunmuş (${JSON.stringify({ companyType: ayar1.companyType, periodStart: ayar1.periodStart })})`);
    const iz = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM activity_log WHERE user_id = ${yonetici.id} AND detail LIKE '%Şahıs%'`.catch(() => [{ n: -1 }]);
    denetle(iz[0].n >= 1, `işlem geçmişine düştü (${iz[0].n})`);
    // Kartın "Nasıl hesaplandı"sı açılır
    await t.sayfa.tap('[data-vergi-karti="kar"] summary');
    denetle(await t.sayfa.evaluate(() => (document.querySelector('[data-vergi-karti="kar"] details') as HTMLDetailsElement).open), "'Nasıl hesaplandı' açılır");
    await duzen(t.sayfa, "Vergi (şahıs) 320 px", EKRAN_ALANI);
    await ekran(t.sayfa, "vergi-sahis-320");
    await t.baglam.close();

    // 3. Ayarlar › Şirket tipi, 768 px (dokunmatik)
    console.log("3. Ayarlar › Şirket tipi (768 px)");
    const a = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, yonetici, DOKUNMATIK(768, 1024));
    await a.sayfa.goto(`${BASE}/panel/ayarlar#sirket`, { waitUntil: "networkidle" });
    await a.sayfa.waitForSelector("#sirket input[name='sirket-tipi']", { state: "visible", timeout: 30_000 });
    denetle(await a.sayfa.evaluate(() => (document.querySelector("#sirket input[value='sahis']") as HTMLInputElement).checked), "kayıtlı tip seçili gelir (Şahıs)");
    const sira = await a.sayfa.evaluate(() => {
      const s = document.querySelector("#sirket");
      const b = document.querySelector("#bordro");
      return !!s && !!b && Boolean(s.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    denetle(sira, "Şirket tipi Personel bordrosu'nun üstünde");
    await a.sayfa.tap("#sirket label:has(input[value='limited'])");
    await a.sayfa.waitForSelector("#sirket input[name='sirket-ilk']", { state: "visible" });
    await a.sayfa.tap("#sirket label:has(input[value='ilk'])");
    await a.sayfa.waitForSelector("#sirket-kurulus-yili", { state: "visible" });
    const gelecek = String(new Date().getFullYear() + 1);
    await a.sayfa.fill("#sirket-kurulus-yili", gelecek);
    await a.sayfa.waitForSelector("#sirket [role='alert']");
    denetle(/sonra olamaz/.test(await metinOf(a.sayfa, "#sirket [role='alert']")), `gelecek yıl (${gelecek}) uyarı verir`);
    const kaydetKapali = await a.sayfa.evaluate(() => [...document.querySelectorAll("#sirket button")].filter((x) => x.textContent?.trim() === "Kaydet" && (x as HTMLElement).offsetParent !== null).every((x) => x.hasAttribute("disabled")));
    denetle(kaydetKapali, "hatalı yılda Kaydet kapalı");
    await duzen(a.sayfa, "Ayarlar › Şirket tipi (uyarıyla) 768 px", ["#sirket"]);
    const buYil = String(new Date().getFullYear());
    await a.sayfa.fill("#sirket-kurulus-yili", buYil);
    await a.sayfa.waitForFunction(() => !document.querySelector("#sirket [role='alert']"));
    await a.sayfa.tap("#sirket button:has-text('Kaydet'):visible");
    await bekle(async () => (await ayarOku()).companyType === "limited", 20_000, "limited kaydı");
    const ayar2 = await ayarOku();
    denetle(ayar2.firstActivity === "ilk" && ayar2.foundedYear === Number(buYil) && ayar2.periodStart === "2026-06-25", `kayıt: limited, ilk kez ${buYil}, bordronun alanı korunmuş`);
    await a.sayfa.waitForFunction(() => !/değişti/.test(document.querySelector("#sirket")?.textContent ?? ""), undefined, { timeout: 20_000 });
    await duzen(a.sayfa, "Ayarlar › Şirket tipi (kaydedildi) 768 px", ["#sirket"]);
    await ekran(a.sayfa, "ayarlar-sirket-768");

    // 4. Vergi limitedle: 768 ve 1280 px; çapa ve eski adres
    console.log("4. Vergi limitedle (768, 1280 px)");
    await vergiyiAc(a.sayfa);
    const kar = await metinOf(a.sayfa, '[data-vergi-karti="kar"]');
    denetle(/Asgari kurumlar vergisi \(%10\)/.test(kar) && /Muaf: ilk 3 hesap dönemi/.test(kar), "kurumda asgari kurumlar vergisi satırı, ilk kez kurulduğu için muaf");
    denetle(/Kâr dağıtılırsa ortağa %15 stopaj/.test(kar), "kâr payı stopajı notu");
    denetle(/%25/.test(await metinOf(a.sayfa, '[data-vergi-karti="gecici"]')), "kurumun geçici vergisi %25'le");
    denetle(/Şirket tipi: Limited şirket/.test(await metinOf(a.sayfa, "[data-vergi-ekrani]")), "ekranın başında 'Limited şirket'");
    await duzen(a.sayfa, "Vergi (limited) 768 px", EKRAN_ALANI);
    await ekran(a.sayfa, "vergi-limited-768");
    await a.baglam.close();
    const b2 = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, yonetici, BILGISAYAR);
    await vergiyiAc(b2.sayfa);
    await b2.sayfa.waitForSelector('[data-vergi-karti="kar"] [data-tutar]', { timeout: 20_000 });
    await duzen(b2.sayfa, "Vergi (limited) 1280 px", EKRAN_ALANI, false);
    await dlYapisi(b2.sayfa, "Vergi (limited) 1280 px");
    await ekran(b2.sayfa, "vergi-limited-1280");
    await vergiyiAc(b2.sayfa, "#gecici");
    await b2.sayfa.waitForSelector("#gecici[data-hash-hit]", { timeout: 10_000 }).catch(() => {});
    denetle(await varMi(b2.sayfa, "#gecici[data-hash-hit]"), "⌘K çapası (#gecici) geçici vergi kartını işaretler");
    await b2.sayfa.goto(`${BASE}${VERGI}/demirbas`, { waitUntil: "networkidle" });
    denetle(new URL(b2.sayfa.url()).pathname === VERGI, `eski alt adres Vergi'ye yönlenir (${new URL(b2.sayfa.url()).pathname})`);
    await b2.baglam.close();
    const t2 = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, yonetici, DOKUNMATIK(320, 640));
    await vergiyiAc(t2.sayfa);
    await t2.sayfa.waitForSelector('[data-vergi-karti="kar"] [data-tutar]', { timeout: 20_000 });
    await duzen(t2.sayfa, "Vergi (limited) 320 px", EKRAN_ALANI);
    await ekran(t2.sayfa, "vergi-limited-320");
    await t2.baglam.close();

    // 5. Müdür
    console.log("5. Müdür");
    const m = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, mudur, DOKUNMATIK(320, 640));
    await m.sayfa.goto(`${BASE}${VERGI}`, { waitUntil: "networkidle" });
    denetle(new URL(m.sayfa.url()).pathname === "/panel/bugun", `müdür Vergi'yi açamaz (${new URL(m.sayfa.url()).pathname})`);
    await m.sayfa.goto(`${BASE}/panel/ayarlar#sirket`, { waitUntil: "networkidle" });
    denetle(new URL(m.sayfa.url()).pathname === "/panel/bugun", "müdür Ayarlar'ı (Şirket tipi) açamaz");
    await m.baglam.close();
    const mb = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, mudur, BILGISAYAR);
    await mb.sayfa.goto(`${BASE}/panel/bugun`, { waitUntil: "networkidle" });
    denetle((await mb.sayfa.evaluate(() => document.querySelectorAll("a[href^='/panel/vergi']").length)) === 0, "müdürün menüsünde Vergi yok");

    await mb.baglam.close();
  } finally {
    await tarayici.close();
    if (sunucu) await sunucuyuKapat(sunucu);
    await sql`DELETE FROM users WHERE email IN ${sql(EPOSTALAR)}`.catch(() => {});
    await sql`DELETE FROM fixed_expenses WHERE name = ${YURT_DISI}`.catch(() => {});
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

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
