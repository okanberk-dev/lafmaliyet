/**
 * Mağazada kim ne görür, ne yapar (KP-56; docs/MAGAZA-STOK.md › Kim ne görür, ne yapar): gerçek tarayıcı denemesi. Panelin
 * derlenmiş hali (`next build`) kendi portunda ve kendi veritabanında açılır; Chromium (Playwright) ile:
 *
 * 1. Yabancı para birimli mağaza (KES, İngilizce): personel 320 px telefonda Bugün'de "Today in the store" kartını görür
 *    (süren sayım, taslak mal kabul, vardiyası; onay bekleyen ve stok çıkışı satırı yok), "Bugün kafede" ve Bar ekranı yok,
 *    tutar ve para birimi yok; alt menü tablonun satırı (Sayım, Ürün bul, Mal kabul, Bugün, Kontrol); karttaki sayım satırı
 *    sayımı açar. Müdür 768 px'te tamamlanmayı bekleyen stok çıkışını da görür. Yönetici 320 ve 1280 px'te: alt menü
 *    asistanlı satır, kart, "Ayın işleri Genel bakış'ta" yok, sayfadaki her bağlantı KES'te açık (parasız) ekrana gider.
 * 2. Türk lirası mağaza (Türkçe): müdür 768 px'te "Sayım onayınızı bekliyor" ve tek taslak mal kabul (belgeye götürür); personel
 *    320 px'te onay satırını görmez; alt menüler tablonun satırları; yönetici 1280 px'te "Ayın işleri" bağlantısı yerinde.
 * 3. Şubesiz personel (320 px): Bugün'de mağaza kartı yok, alt menüde ve menüde mağaza öğesi yok; mağaza ekranları boş durum
 *    ("Hesabınızda şube yok…"); mağazayı çerezle seçmiş olsa da aynı. Kontrol listelerinde "Tümü"de mağazanın satırı ve kendi
 *    listesi yok; bütün şubelerin listesi `?sube=<mağaza>` ile açılınca şube sorusu yalnız kafe şubelerinin düğmesiyle gelir,
 *    mağazanın kendi listesi adresle açılmaz (KP-56 incelemesi, kural b). Kasa raporu, Vardiya ve stok sayfalarının "Hangi
 *    şubenin …?" sorusunda mağazanın düğmesi yok (KP-56 artığı).
 * 4. Kafe (Tuzla) bugünkü gibi: personel 320 ve 1280 px'te "Bugün kafede" kartı (vardiya satırı, Bar ekranı düğmesi), mağaza kartı
 *    yok, alt menü kafenin (bottomNavFor ile aynı); yönetici Tuzla'da "Ayın işleri" bağlantısını görür.
 * 5. Düzen: 320 ve 768 px'te yatay taşma yok, mağaza kartının ve alt menünün dokunmatik hedefleri en az 44 px; 1280 px'te alt
 *    menü gizli, taşma yok; İngilizce kartta Türkçe harf yok.
 *
 *   createdb lm_kp56_e2e
 *   DATABASE_URL=postgres://localhost/lm_kp56_e2e npx tsx scripts/predeploy.ts     # göçler ve başlangıç verisi (yerel)
 *   npx next build
 *   NODE_PATH=<playwright'ın node_modules'ü> E2E_DATABASE_URL=postgres://localhost/lm_kp56_e2e npx tsx scripts/magaza-yetkileri-e2e.ts
 *
 * Seçenekler (ortam): E2E_PORT (3925), E2E_EKRAN (ekran görüntülerinin klasörü; verilmezse alınmaz; tam sayfa görüntü
 * telefonun pointer: coarse öykünmesini düşürebilir, 44 px denetimi için görüntüsüz koşun). Playwright panelin bağımlılığı
 * değil: projede yoksa NODE_PATH'teki kurulum kullanılır. Saf kurallar tests/magaza-yetkileri.test.ts ve
 * tests/magaza-gunu.test.ts, veri katmanı ve kapılar tests/magaza-yetkileri-db.test.ts.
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
const PORT = Number(process.env.E2E_PORT ?? 3925);
const BASE = `http://localhost:${PORT}`;
const EKRAN = process.env.E2E_EKRAN?.trim() || null;
const KES = "e2e-yetki-kes";
const TRY = "e2e-yetki-try";
const SUBELER = [KES, TRY];
/** Vardiyası yazılan şubeler: iki mağaza ve Tuzla */
const VARDIYALI = [KES, TRY, "tuzla"];
const EPOSTALAR = ["e2e-yt-yonetici@ornek.test", "e2e-yt-kes-mudur@ornek.test", "e2e-yt-kes-personel@ornek.test", "e2e-yt-try-mudur@ornek.test", "e2e-yt-try-personel@ornek.test", "e2e-yt-subesiz@ornek.test", "e2e-yt-tuzla@ornek.test"];
const STOKLU = ["barkod", "varyant", "stok", "malkabul", "sayim"];
/** Kontrol listeleri: bütün şubelerin listesi ve KES mağazasının kendi listesi */
const LISTELER = ["E2E ortak liste", "E2E Kilimani listesi"];
const KES_TIPI = { businessType: "perakende", sector: "ev_yasam", country: "KE" };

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
  url(): string;
  evaluate<T, A = undefined>(f: (a: A) => T | Promise<T>, a?: A): Promise<T>;
  waitForFunction<A>(f: (a: A) => unknown, a?: A, o?: Record<string, unknown>): Promise<unknown>;
  waitForURL(re: RegExp, o?: Record<string, unknown>): Promise<void>;
  waitForSelector(s: string, o?: Record<string, unknown>): Promise<unknown>;
  click(s: string, o?: Record<string, unknown>): Promise<void>;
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

type Rol = "admin" | "manager" | "staff";
interface Kisi {
  id: number;
  name: string;
  role: Rol;
  branchId: string | null;
  sv: number;
}
type KisiAdi = "yonetici" | "kesMudur" | "kesPersonel" | "tryMudur" | "tryPersonel" | "subesiz" | "tuzla";

/** Deneme şubeleri, kişiler ve bugünün vardiyası; önceki koşunun izleri önce silinir (yalnız bu yerel veritabanı) */
async function hazirla(sql: postgres.Sql, gun: string): Promise<Record<KisiAdi, Kisi>> {
  const belgeler = sql`SELECT id FROM magaza_stok_belgeleri WHERE branch_id IN ${sql(SUBELER)}`;
  await sql`DELETE FROM magaza_stok_cihazlari WHERE belge_id IN (${belgeler})`;
  await sql`DELETE FROM magaza_stok_belge_satirlari WHERE belge_id IN (${belgeler})`;
  await sql`DELETE FROM magaza_stok_okutmalari WHERE belge_id IN (${belgeler})`;
  await sql`DELETE FROM magaza_stok_belgeleri WHERE branch_id IN ${sql(SUBELER)}`;
  await sql`DELETE FROM shifts WHERE branch_id IN ${sql(VARDIYALI)} AND date = ${gun}`;
  const listeler = sql`SELECT id FROM checklist_templates WHERE name IN ${sql(LISTELER)}`;
  await sql`DELETE FROM checklist_answers WHERE run_id IN (SELECT id FROM checklist_runs WHERE template_id IN (${listeler}))`;
  await sql`DELETE FROM checklist_runs WHERE template_id IN (${listeler})`;
  await sql`DELETE FROM checklist_templates WHERE name IN ${sql(LISTELER)}`;
  await sql`DELETE FROM activity_log WHERE user_id IN (SELECT id FROM users WHERE email IN ${sql(EPOSTALAR)})`.catch(() => {});
  await sql`DELETE FROM users WHERE email IN ${sql(EPOSTALAR)}`;
  await sql`DELETE FROM branches WHERE id IN ${sql(SUBELER)}`;
  await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order, country, currency, business_type, sector, locale, features)
            VALUES (${KES}, 'Kilimani E2E', 'fiziksel', 'asilpos', true, 42, 'KE', 'KES', 'perakende', 'ev_yasam', 'en', ${sql.array(STOKLU)})`;
  await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order, country, currency, business_type, sector, locale, features)
            VALUES (${TRY}, 'Alsancak E2E', 'fiziksel', 'asilpos', true, 43, 'TR', 'TRY', 'perakende', 'ev_yasam', 'tr', ${sql.array(STOKLU)})`;
  // Tuzla (kafe): başlangıç verisinde yoksa eklenir
  await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order, country, currency, business_type, locale, features)
            VALUES ('tuzla', 'Tuzla', 'fiziksel', 'asilpos', true, 0, 'TR', 'TRY', 'kafe', 'tr', ${sql.array(["siparis", "garson"])}) ON CONFLICT (id) DO NOTHING`;
  const kisi = async (name: string, email: string, role: Rol, sube: string | null): Promise<Kisi> => {
    const [r] = await sql<{ id: number; session_version: number }[]>`
      INSERT INTO users (name, email, role, branch_id, password_hash) VALUES (${name}, ${email}, ${role}, ${sube}, 'x') RETURNING id, session_version`;
    return { id: r.id, name, role, branchId: sube, sv: r.session_version };
  };
  const k: Record<KisiAdi, Kisi> = {
    yonetici: await kisi("Asıl E2E", EPOSTALAR[0], "admin", null),
    kesMudur: await kisi("Wanjiru", EPOSTALAR[1], "manager", KES),
    kesPersonel: await kisi("Otieno", EPOSTALAR[2], "staff", KES),
    tryMudur: await kisi("Zeynep", EPOSTALAR[3], "manager", TRY),
    tryPersonel: await kisi("Mert", EPOSTALAR[4], "staff", TRY),
    subesiz: await kisi("Şubesiz", EPOSTALAR[5], "staff", null),
    tuzla: await kisi("Ayşe", EPOSTALAR[6], "staff", "tuzla"),
  };
  const vardiya = (sube: string, x: Kisi) => sql`
    INSERT INTO shifts (branch_id, date, person_ref, user_id, person_name, kind, start_min, end_min)
    VALUES (${sube}, ${gun}, ${`u:${x.id}`}, ${x.id}, ${x.name}, 'work', 540, 1020)`;
  await vardiya(KES, k.kesPersonel);
  await vardiya(TRY, k.tryPersonel);
  await vardiya("tuzla", k.tuzla);
  // Personelin doldurduğu iki liste, gün boyu açık
  for (const [ad, sube] of [
    [LISTELER[0], null],
    [LISTELER[1], KES],
  ] as const) {
    const [t] = await sql<{ id: number }[]>`
      INSERT INTO checklist_templates (name, branch_id, schedule, opens_at, due_at, staff_allowed, active_from)
      VALUES (${ad}, ${sube}, 'daily', '00:00', '23:59', true, '2020-01-01') RETURNING id`;
    await sql`INSERT INTO checklist_items (template_id, label, type) VALUES (${t.id}, 'Işıklar açık', 'check')`;
  }
  return k;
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

/** Yatay taşma yok; verilen alanlardaki görünür hedefler en az 44 px (dokunmatikte) */
async function duzen(sayfa: Sayfa, ad: string, alan: string[], dokunmatik = true): Promise<void> {
  const d = await sayfa.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  denetle(d.sw <= d.cw, `${ad}: yatay taşma yok (${d.sw} / ${d.cw} px)`);
  if (!dokunmatik) return;
  const kucuk: string[] = [];
  const hedef = alan.flatMap((a) => [`${a} button`, `${a} a`]).join(", ");
  let sayi = 0;
  for (const o of await sayfa.$$(hedef)) {
    if (!(await o.isVisible())) continue;
    const k = await o.boundingBox();
    if (!k || k.width === 0) continue;
    sayi++;
    if (k.height < 43.5 || k.width < 43.5) kucuk.push(`${await o.evaluate((e) => e.getAttribute("aria-label") ?? e.textContent?.trim().slice(0, 24) ?? e.tagName)} ${Math.round(k.width)}x${Math.round(k.height)}`);
  }
  const kaba = kucuk.length ? await sayfa.evaluate(() => `pointer:coarse=${matchMedia("(pointer: coarse)").matches}`) : "";
  denetle(sayi > 0 && kucuk.length === 0, `${ad}: ${sayi} dokunmatik hedef en az 44 px${kucuk.length ? ` (küçük: ${kucuk.join(", ")}; ${kaba})` : ""}`);
}

async function ekran(sayfa: Sayfa, ad: string): Promise<void> {
  if (!EKRAN) return;
  await sayfa.screenshot({ path: join(EKRAN, `${ad}.png`), fullPage: true });
}

const metinOf = (sayfa: Sayfa, s: string) => sayfa.evaluate((x) => document.querySelector(x)?.textContent?.replace(/\s+/g, " ").trim() ?? "", s);
const varMi = (sayfa: Sayfa, s: string) => sayfa.evaluate((x) => !!document.querySelector(x), s);
/** Alt menünün hücre adları (görünen yazı) ve bağlantıları */
const altMenu = (sayfa: Sayfa) =>
  sayfa.evaluate(() =>
    [...document.querySelectorAll("[data-mobile-nav] li")].map((li) => ({
      ad: li.querySelector("span.truncate")?.textContent?.trim() ?? "",
      href: li.querySelector("a")?.getAttribute("href") ?? null,
    })),
  );
const altMenuGorunur = (sayfa: Sayfa) => sayfa.evaluate(() => {
  const n = document.querySelector("[data-mobile-nav]");
  return !!n && getComputedStyle(n).display !== "none";
});
/** Mağaza kartının satırları: yazı ve bağlantı */
const kartSatirlari = (sayfa: Sayfa) =>
  sayfa.evaluate(() =>
    [...document.querySelectorAll("[data-bugun-magaza] [data-component='recent-activity'] li a")].map((a) => ({
      metin: a.textContent?.replace(/\s+/g, " ").trim() ?? "",
      href: a.getAttribute("href") ?? "",
    })),
  );
/** Sayfadaki panel bağlantıları: `tumu` false ise yalnız ana içerik ve alt menü (kenar çubuğu tests/ekran-para.test.ts'te) */
const panelBaglantilari = (sayfa: Sayfa, tumu = false) =>
  sayfa.evaluate(
    (t) => [...new Set([...document.querySelectorAll(t ? "a[href^='/panel']" : "main a[href^='/panel'], [data-mobile-nav] a[href^='/panel']")].map((a) => a.getAttribute("href")!))],
    tumu,
  );
const PARA_IZI = /₺|\bTL\b|\bKES\b|KSh/;

async function main() {
  if (!DB_URL) {
    console.error("E2E_DATABASE_URL tanımlı değil (bu bilgisayardaki, göçleri uygulanmış bir veritabanı).");
    process.exit(2);
  }
  if (!isLocalDbUrl(DB_URL)) {
    console.error("E2E_DATABASE_URL bu bilgisayardaki bir Postgres olmalı: deneme şube, kişi ve belge yazar.");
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
  const { BRANCH_COOKIE } = await import("../src/lib/branches");
  const { businessDate } = await import("../src/lib/cash-report");
  const { ekranParadaAcik } = await import("../src/lib/ekran-para");
  const { MAGAZA_ALT_MENUSU } = await import("../src/lib/perakende/magaza-yetkileri");
  const { bottomNavFor } = await import("../src/components/panel/nav");
  const b = await import("../src/server/perakende/stok-belgesi");
  const imzala = (k: Kisi) => session.signSession({ sub: String(k.id), name: k.name, role: k.role, sv: k.sv });

  const sql = postgres(DB_URL, { max: 2, onnotice: () => {} });
  const env = { ...yalnizBuAdres(DB_URL), AUTH_SECRET, ADMIN_2FA_OPTIONAL: "1" };
  let sunucu: ChildProcess | null = null;
  const tarayici = await pw.chromium.launch();
  const baglamlar: Baglam[] = [];

  /** Kişinin oturumu (ve `sube` verilirse şube çerezi) yeni bağlamda */
  const oturumlu = async (k: Kisi, o: Record<string, unknown>, sube?: string): Promise<Sayfa> => {
    const baglam = await tarayici.newContext(o);
    baglamlar.push(baglam);
    const guvenli = session.SESSION_COOKIE.startsWith("__Host-");
    await baglam.addCookies([
      { name: session.SESSION_COOKIE, value: await imzala(k), url: guvenli ? BASE.replace(/^http:/, "https:") : BASE, httpOnly: true, secure: guvenli, sameSite: "Lax" },
      ...(sube ? [{ name: BRANCH_COOKIE, value: sube, url: BASE, sameSite: "Lax" }] : []),
    ]);
    const sayfa = await baglam.newPage();
    sayfa.on("pageerror", (e) => hatalar.push(`sayfa hatası (${k.name}): ${e.message}`));
    return sayfa;
  };
  const bugun = async (sayfa: Sayfa) => {
    await sayfa.goto(`${BASE}/panel/bugun`, { waitUntil: "networkidle" });
    // Yükleme iskeleti ("Yükleniyor…") gidip içerik gelene dek
    await sayfa.waitForFunction(() => {
      const m = document.querySelector("main");
      return !!m?.querySelector("h1") && !m.textContent?.includes("Yükleniyor…");
    }, undefined, { timeout: 30_000 });
  };
  const altMenuAdlari = async (sayfa: Sayfa) => (await altMenu(sayfa)).map((x) => x.ad).join(", ");

  try {
    const gun = businessDate(new Date());
    console.log(`Veri: iki mağaza (KES, TRY), yedi kişi, bugünün (${gun}) vardiyası, sayım ve taslak belgeler`);
    const k = await hazirla(sql, gun);
    const stokKisi = (x: Kisi) => ({ id: x.id, name: x.name, role: x.role, branchId: x.branchId });
    // KES: personelin süren sayımı ve taslak mal kabulü, müdürün taslak stok çıkışı
    const kesSayim = (await b.belgeAc(stokKisi(k.kesPersonel), KES, { tur: "sayim", kapsam: "tam" })).id;
    const kesMalKabul = (await b.belgeAc(stokKisi(k.kesPersonel), KES, { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "INV-0056", tedarikciAdi: "Acme Textiles" })).id;
    const kesCikis = (await b.belgeAc(stokKisi(k.kesMudur), KES, { tur: "cikis", neden: "hasar" })).id;
    // TRY: incelemede sayım (kasanın sonucu yazılmış gibi; burada doğrudan) ve tek taslak mal kabul
    const trySayim = (await b.belgeAc(stokKisi(k.tryMudur), TRY, { tur: "sayim", kapsam: "tam" })).id;
    await sql`UPDATE magaza_stok_belgeleri SET durum = 'incelemede' WHERE id = ${trySayim}`;
    const tryMalKabul = (await b.belgeAc(stokKisi(k.tryPersonel), TRY, { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "FTR-2026-0042", tedarikciAdi: "Ege Tekstil" })).id;

    sunucu = sunucuyuAc(env);
    await bekle(async () => (await fetch(`${BASE}/giris`, { redirect: "manual" })).status < 500, 90_000, "sunucu açılmadı");
    console.log(`Sunucu ${BASE}, Chromium ${tarayici.version()}`);

    // ── 1. KES mağaza ───────────────────────────────────────────────────────────────────────────────────────────────
    console.log("1a. KES mağaza · personel · 320 px");
    const kp = await oturumlu(k.kesPersonel, TELEFON(320, 640));
    await bugun(kp);
    denetle(await varMi(kp, "[data-bugun-magaza][lang='en']"), "mağaza kartı İngilizce (lang=en)");
    denetle((await metinOf(kp, "[data-bugun-magaza] h2")) === "Today in the store", `kartın başlığı ("${await metinOf(kp, "[data-bugun-magaza] h2")}")`);
    const kpSatir = await kartSatirlari(kp);
    denetle(
      JSON.stringify(kpSatir) ===
        JSON.stringify([
          { metin: "Count in progress", href: `/panel/magaza/sayim/${kesSayim}` },
          { metin: "1 goods receipt in draft", href: `/panel/magaza/mal-kabul/${kesMalKabul}` },
          { metin: "On shift: Otieno 09:00–17:00", href: "/panel/vardiya" },
        ]),
      `personelin satırları: kendi işi ve vardiyası; onay ve stok çıkışı yok (${JSON.stringify(kpSatir)})`,
    );
    const kpKart = await metinOf(kp, "[data-bugun-magaza]");
    denetle(!/[çğışöüÇĞİŞÖÜ]/.test(kpKart), `kartta Türkçe harf yok ("${kpKart.slice(0, 120)}")`);
    const kpMain = await metinOf(kp, "main");
    denetle(!/Bugün kafede|Bar ekranı/.test(kpMain), "mağazada \"Bugün kafede\" kartı ve Bar ekranı yok");
    denetle(!PARA_IZI.test(kpMain), `KES mağazasının Bugün'ünde tutar ya da para birimi yok${PARA_IZI.test(kpMain) ? ` ("${PARA_IZI.exec(kpMain)?.[0]}")` : ""}`);
    denetle((await altMenuAdlari(kp)) === MAGAZA_ALT_MENUSU.personel.kes, `alt menü tablonun satırı ("${await altMenuAdlari(kp)}")`);
    const kpLinkler = await panelBaglantilari(kp);
    const kapaliLink = kpLinkler.filter((h) => !ekranParadaAcik(h, "KES", KES_TIPI));
    denetle(kapaliLink.length === 0, `sayfadaki ${kpLinkler.length} bağlantının hepsi KES'te açık ekrana${kapaliLink.length ? ` (kapalı: ${kapaliLink.join(", ")})` : ""}`);
    await duzen(kp, "KES Bugün (personel) 320 px", ["[data-bugun-magaza]", "[data-mobile-nav]"]);
    await ekran(kp, "kes-bugun-personel-320");
    // Karttaki sayım satırı sayımı açar
    await kp.click(`[data-bugun-magaza] a[href='/panel/magaza/sayim/${kesSayim}']`);
    await kp.waitForURL(new RegExp(`/panel/magaza/sayim/${kesSayim}$`), { timeout: 20_000 }).catch(() => {});
    denetle(kp.url().endsWith(`/panel/magaza/sayim/${kesSayim}`), `karttaki sayım satırı sayımı açtı (${kp.url()})`);

    console.log("1b. KES mağaza · müdür · 768 px");
    const km = await oturumlu(k.kesMudur, TELEFON(768, 1024));
    await bugun(km);
    const kmSatir = await kartSatirlari(km);
    denetle(
      JSON.stringify(kmSatir.map((x) => x.metin)) === JSON.stringify(["Count in progress", "1 goods receipt in draft", "1 stock removal waiting to be completed", "On shift: Otieno 09:00–17:00"]),
      `müdürde tamamlanmayı bekleyen stok çıkışı da var (${JSON.stringify(kmSatir.map((x) => x.metin))})`,
    );
    denetle(kmSatir[2]?.href === `/panel/magaza/stok-cikisi/${kesCikis}`, `tek stok çıkışı belgeye götürür (${kmSatir[2]?.href})`);
    const kmMain = await metinOf(km, "main");
    denetle(!PARA_IZI.test(kmMain) && !/Şubelerde|Yaklaşan ödemeler|İçgörüler|Kritik stok/.test(kmMain), "KES'te müdürün Bugün'ünde para kartı yok");
    denetle((await altMenuAdlari(km)) === MAGAZA_ALT_MENUSU.mudur.kes, `alt menü 768 px'te tablonun satırı ("${await altMenuAdlari(km)}")`);
    await duzen(km, "KES Bugün (müdür) 768 px", ["[data-bugun-magaza]", "[data-mobile-nav]"]);
    await ekran(km, "kes-bugun-mudur-768");

    console.log("1c. KES mağaza · yönetici · 320 ve 1280 px");
    const ky = await oturumlu(k.yonetici, TELEFON(320, 640), KES);
    await bugun(ky);
    const asistanli = MAGAZA_ALT_MENUSU.yonetici.kes.match(/\(asistanla: (.+)\)$/)?.[1];
    const kyAlt = await altMenuAdlari(ky);
    denetle(kyAlt === asistanli || kyAlt === MAGAZA_ALT_MENUSU.yonetici.kes.replace(/ \(asistanla: .+\)$/, ""), `yöneticinin alt menüsü tablonun satırı ("${kyAlt}")`);
    denetle((await kartSatirlari(ky)).length === 4, "yöneticide kart dört satır (onay bekleyenlerle)");
    denetle(!(await varMi(ky, "main a[href='/panel']")), "KES'te \"Ayın işleri Genel bakış'ta\" bağlantısı yok");
    const kyLinkler = await panelBaglantilari(ky);
    const kyKapali = kyLinkler.filter((h) => !ekranParadaAcik(h, "KES", KES_TIPI));
    denetle(kyKapali.length === 0, `yöneticinin sayfasındaki ${kyLinkler.length} bağlantının hepsi KES'te açık ekrana${kyKapali.length ? ` (kapalı: ${kyKapali.join(", ")})` : ""}`);
    denetle(!PARA_IZI.test(await metinOf(ky, "main")), "yöneticinin KES Bugün'ünde tutar ve para birimi yok");
    await duzen(ky, "KES Bugün (yönetici) 320 px", ["[data-bugun-magaza]", "[data-mobile-nav]"]);
    await ekran(ky, "kes-bugun-yonetici-320");
    const kyg = await oturumlu(k.yonetici, BILGISAYAR, KES);
    await bugun(kyg);
    denetle(!(await altMenuGorunur(kyg)), "1280 px'te alt menü gizli");
    denetle(await varMi(kyg, "[data-bugun-magaza]"), "1280 px'te mağaza kartı");
    const kygMenu = await kyg.evaluate(() => [...document.querySelectorAll("nav a[href]")].map((a) => a.getAttribute("href")));
    denetle(kygMenu.includes("/panel/bugun") && kygMenu.includes("/panel/magaza/sayim"), "KES'te menüde Bugün ve Sayım");
    denetle(!PARA_IZI.test(await metinOf(kyg, "main")), "1280 px'te de tutar yok");
    await duzen(kyg, "KES Bugün (yönetici) 1280 px", [], false);
    await ekran(kyg, "kes-bugun-yonetici-1280");

    // ── 2. TRY mağaza ───────────────────────────────────────────────────────────────────────────────────────────────
    console.log("2a. TRY mağaza · müdür · 768 px");
    const tm = await oturumlu(k.tryMudur, TELEFON(768, 1024));
    await bugun(tm);
    denetle(await varMi(tm, "[data-bugun-magaza][lang='tr']"), "mağaza kartı Türkçe (lang=tr)");
    denetle((await metinOf(tm, "[data-bugun-magaza] h2")) === "Bugün mağazada", "kartın başlığı \"Bugün mağazada\"");
    const tmSatir = await kartSatirlari(tm);
    denetle(
      JSON.stringify(tmSatir) ===
        JSON.stringify([
          { metin: "Sayım onayınızı bekliyor", href: `/panel/magaza/sayim/${trySayim}` },
          { metin: "1 mal kabul taslakta", href: `/panel/magaza/mal-kabul/${tryMalKabul}` },
          { metin: "Vardiyada: Mert 09:00–17:00", href: "/panel/vardiya" },
        ]),
      `müdürün satırları: onay bekleyen sayım, tek taslak mal kabul, vardiya; stok çıkışı yok (${JSON.stringify(tmSatir)})`,
    );
    denetle(!/Bugün kafede|Bar ekranı/.test(await metinOf(tm, "main")), "Türk lirası mağazada da \"Bugün kafede\" ve Bar ekranı yok");
    denetle((await altMenuAdlari(tm)) === MAGAZA_ALT_MENUSU.mudur.try, `alt menü tablonun satırı ("${await altMenuAdlari(tm)}")`);
    await duzen(tm, "TRY Bugün (müdür) 768 px", ["[data-bugun-magaza]", "[data-mobile-nav]"]);
    await ekran(tm, "try-bugun-mudur-768");

    console.log("2b. TRY mağaza · personel · 320 px");
    const tp = await oturumlu(k.tryPersonel, TELEFON(320, 640));
    await bugun(tp);
    const tpSatir = await kartSatirlari(tp);
    denetle(JSON.stringify(tpSatir.map((x) => x.metin)) === JSON.stringify(["1 mal kabul taslakta", "Vardiyada: Mert 09:00–17:00"]), `personel onay bekleyen sayımı görmez (${JSON.stringify(tpSatir.map((x) => x.metin))})`);
    denetle((await altMenuAdlari(tp)) === MAGAZA_ALT_MENUSU.personel.try, `alt menü tablonun satırı ("${await altMenuAdlari(tp)}")`);
    await duzen(tp, "TRY Bugün (personel) 320 px", ["[data-bugun-magaza]", "[data-mobile-nav]"]);
    await ekran(tp, "try-bugun-personel-320");

    console.log("2c. TRY mağaza · yönetici · 1280 px");
    const ty = await oturumlu(k.yonetici, BILGISAYAR, TRY);
    await bugun(ty);
    denetle(await varMi(ty, "[data-bugun-magaza]"), "yöneticide mağaza kartı");
    denetle(await varMi(ty, "main a[href='/panel']"), "Türk lirası mağazada \"Ayın işleri Genel bakış'ta\" bağlantısı yerinde");
    await duzen(ty, "TRY Bugün (yönetici) 1280 px", [], false);
    await ekran(ty, "try-bugun-yonetici-1280");

    // ── 3. Şubesiz personel ─────────────────────────────────────────────────────────────────────────────────────────
    for (const cerez of [undefined, KES]) {
      const ad = cerez ? "çerezle KES seçili" : "çerezsiz";
      console.log(`3. Şubesiz personel · 320 px · ${ad}`);
      const sp = await oturumlu(k.subesiz, TELEFON(320, 640), cerez);
      await bugun(sp);
      denetle(!(await varMi(sp, "[data-bugun-magaza]")), `${ad}: Bugün'de mağaza kartı yok`);
      const spAlt = await altMenu(sp);
      denetle(spAlt.length > 0 && !spAlt.some((x) => x.href?.startsWith("/panel/magaza")), `${ad}: alt menüde mağaza öğesi yok ("${spAlt.map((x) => x.ad).join(", ")}")`);
      denetle(!(await panelBaglantilari(sp, true)).some((h) => h.startsWith("/panel/magaza")), `${ad}: sayfada (menü dahil) mağaza bağlantısı yok`);
      for (const yol of ["/panel/magaza/sayim", "/panel/magaza/mal-kabul", "/panel/magaza/urun-bul"]) {
        await sp.goto(`${BASE}${yol}`, { waitUntil: "networkidle" });
        const m = await metinOf(sp, "main");
        denetle(/Hesabınızda şube yok/.test(m) && sp.url().endsWith(yol), `${ad}: ${yol} boş durum ("${m.slice(0, 90)}")`);
      }
      await sp.goto(`${BASE}/panel/magaza/sayim`, { waitUntil: "networkidle" });
      await duzen(sp, `Şubesiz boş durum 320 px (${ad})`, ["main", "[data-mobile-nav]"]);
      if (!cerez) await ekran(sp, "subesiz-sayim-320");
      // Kontrol listeleri (kural b, "Tümü"): kafe şubelerinin satırı var, mağazanınki ve mağazanın kendi listesi yok
      const [ortak, kilimani] = await Promise.all(LISTELER.map(async (x) => (await sql<{ id: number }[]>`SELECT id FROM checklist_templates WHERE name = ${x}`)[0].id));
      await sp.goto(`${BASE}/panel/kontrol`, { waitUntil: "networkidle" });
      const kl = await metinOf(sp, "main");
      denetle(/Tuzla · E2E ortak liste/.test(kl), `${ad}: Kontrol listelerinde Tuzla'nın satırı ("${kl.slice(0, 120)}")`);
      denetle(!/Kilimani E2E|Alsancak E2E|E2E Kilimani listesi/.test(kl), `${ad}: Kontrol listelerinde mağazanın satırı ve listesi yok`);
      denetle(!(await panelBaglantilari(sp, true)).some((h) => h.includes(`sube=${KES}`) || h.includes(`sube=${TRY}`) || h.startsWith(`/panel/kontrol/${kilimani}`)), `${ad}: mağazanın listesine bağlantı yok`);
      await sp.goto(`${BASE}/panel/kontrol/${ortak}?sube=${KES}`, { waitUntil: "networkidle" });
      const soru = await metinOf(sp, "main");
      denetle(/Hangi şubenin listesi\?/.test(soru) && /Tuzla/.test(soru) && !/Kilimani E2E|Alsancak E2E/.test(soru), `${ad}: ?sube=mağaza yok sayılır, şube sorusunda yalnız kafe şubeleri ("${soru.slice(0, 160)}")`);
      await duzen(sp, `Şubesiz şube sorusu 320 px (${ad})`, ["main"]);
      await sp.goto(`${BASE}/panel/kontrol/${kilimani}`, { waitUntil: "networkidle" });
      denetle(new URL(sp.url()).pathname === "/panel/kontrol", `${ad}: mağazanın kendi listesi adresle açılmaz (${sp.url()})`);
      // Kasa, vardiya ve stok sayfalarının "Hangi şubenin …?" sorusu (KP-56 artığı): mağazanın düğmesi yok; soru geliyorsa
      // yalnız kafe şubeleriyle, gelmiyorsa sayfa kafeyle açılır. Sayfa başka yere gitmemeli ve boş olmamalı: yönlendirme ya da
      // boş içerik aşağıdaki "mağaza yok" denetimini boşuna geçirirdi
      for (const yol of ["/panel/kasa", "/panel/vardiya", "/panel/sayim", "/panel/sayim/eldeki", "/panel/sayim/mal-girisi", "/panel/sayim/tahmini"]) {
        await sp.goto(`${BASE}${yol}`, { waitUntil: "networkidle" });
        const m = await metinOf(sp, "main");
        denetle(new URL(sp.url()).pathname === yol && m.length > 0, `${ad}: ${yol} açılır (${sp.url()}, "${m.slice(0, 80)}")`);
        const linkler = await panelBaglantilari(sp);
        denetle(!/Kilimani E2E|Alsancak E2E/.test(m) && !linkler.some((h) => h.includes(`sube=${KES}`) || h.includes(`sube=${TRY}`)), `${ad}: ${yol} şube sorusunda mağaza yok ("${m.slice(0, 120)}")`);
        denetle(!/Hangi şube/.test(m) || /Tuzla/.test(m), `${ad}: ${yol} soru varsa kafe şubeleriyle ("${m.slice(0, 120)}")`);
      }
    }
    // Karşılaştırma: KES personeli kendi listesini görür; bütün şubelerin listesi kafelerindir, mağazada satırı yok
    const kpk = await oturumlu(k.kesPersonel, TELEFON(320, 640));
    await kpk.goto(`${BASE}/panel/kontrol`, { waitUntil: "networkidle" });
    const kpkMetin = await metinOf(kpk, "main");
    denetle(/E2E Kilimani listesi/.test(kpkMetin) && !/E2E ortak liste/.test(kpkMetin), `KES personeli yalnız mağazanın listesini görür ("${kpkMetin.slice(0, 120)}")`);

    // ── 4. Kafe (Tuzla) bugünkü gibi ────────────────────────────────────────────────────────────────────────────────
    console.log("4. Tuzla (kafe) · personel 320 ve 1280 px · yönetici 1280 px");
    const [tz] = await sql<{ features: string[] }[]>`SELECT features FROM branches WHERE id = 'tuzla'`;
    const kafeAlt = bottomNavFor("staff", { features: tz.features as never, tip: { businessType: "kafe", sector: null, country: "TR" }, para: "TRY" })
      .map((i) => i.label)
      .join(", ");
    for (const [o, gen] of [
      [TELEFON(320, 640), 320],
      [BILGISAYAR, 1280],
    ] as const) {
      const ts = await oturumlu(k.tuzla, o);
      await bugun(ts);
      denetle(!(await varMi(ts, "[data-bugun-magaza]")), `Tuzla ${gen} px: mağaza kartı yok`);
      const main = await metinOf(ts, "main");
      denetle(/Bugün kafede/.test(main) && /Bar ekranı/.test(main) && /Vardiyada: Ayşe 09:00–17:00/.test(main), `Tuzla ${gen} px: "Bugün kafede" kartı vardiya satırı ve Bar ekranıyla`);
      if (gen === 320) {
        denetle((await altMenuAdlari(ts)) === kafeAlt, `Tuzla alt menüsü kafenin ("${await altMenuAdlari(ts)}" / "${kafeAlt}")`);
        await duzen(ts, "Tuzla Bugün (personel) 320 px", ["[data-mobile-nav]"]);
      } else await duzen(ts, "Tuzla Bugün (personel) 1280 px", [], false);
      await ekran(ts, `tuzla-bugun-personel-${gen}`);
    }
    const tzy = await oturumlu(k.yonetici, BILGISAYAR, "tuzla");
    await bugun(tzy);
    denetle(!(await varMi(tzy, "[data-bugun-magaza]")) && (await varMi(tzy, "main a[href='/panel']")), "Tuzla'da yöneticinin Bugün'ü: mağaza kartı yok, \"Ayın işleri\" bağlantısı yerinde");
    await ekran(tzy, "tuzla-bugun-yonetici-1280");
  } finally {
    for (const x of baglamlar) await x.close().catch(() => {});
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

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
