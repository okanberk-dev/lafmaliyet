/**
 * Mağazada mal kabul ve stok çıkışının gerçek tarayıcı denemesi (KP-49; docs/MAGAZA-STOK.md › Mal kabul ve stok çıkışı
 * ekranları). Panelin derlenmiş hali (`next build`) kendi portunda ve kendi veritabanında açılır; Chromium (Playwright) iki
 * telefon, müdür ve kasa (KP-46b'nin imzalı uçlarıyla, testlerin imza yardımcısı) ile:
 *
 * 1. Personel (320 px) mal kabul açar: tedarikçinin adı yazılmadan açılmaz; tedarikçi ve fatura numarasıyla açar.
 * 2. Klavye gibi okuyucu: aynı kod art arda okutulunca adet artar; bilinmeyen barkod ayrı işaretlenir ve Tamamla'yı neden
 *    durdurduğu yazılır (pencerede onay kapalı); "Undo last scan" ile geri alınır, engel kalkar.
 * 3. İkinci telefon (Kamau) aynı belgeyi okutur, gönderimin ortasında bağlantısı kopar: Tamamla penceresi onu adıyla uyarır,
 *    gönderilmemiş okutmanın yazılmayacağını söyler ve onay kutusu ister; personel tamamlar, belge "kasaya gidiyor". Kamau'nun
 *    geç okutmaları reddedilir: kapanmış fişin ekranında nedeniyle görünür, "Clear list" ile telefondan kalkar.
 * 4. Kasa imzalı uçla listeyi çeker (mal kabul orada), "uygulandı" bildirir; belge "uygulandı", uygulanmayan satır nedeniyle,
 *    geri çekme yok.
 * 5. Aynı fatura numarasıyla ikinci mal kabul: uyarı, "Yine de aç".
 * 6. Stok çıkışı: personel hasarla açar ve okutur ama Tamamla'yı görmez ("yönetici ya da müdür tamamlar"); kayıpta not
 *    zorunlu. Müdür (1280 px) listede "Onay bekliyor" görür, tamamlar; kasa deneme kipinde uygular: belge ve liste
 *    "Applied in training".
 * 7. Geri çekme (onaylanmış mal kabul, hazır neden) ve listeden iptal (taslak çıkış; düğme "Cancel removal"). Şemanın izin
 *    verdiği en uzun boşluksuz belge numarası ve tedarikçi adı 320 px'te taşmaz, Tamamla tıklanır.
 *    Kasanın "ürünü yok" diye beklettiği mal kabulde ürünün adı ve ne olacağı belgede ve listede, sonraki çıkışın Tamamla
 *    penceresinde uyarısı (engellemez); Türkçe ve İngilizce, 320, 390 ve 1280 px.
 * 8. Zayi perakende mağazada kapalı (kafenin "bu şubede kullanılmıyor" kartı, giriş formu yok), Tuzla'da açık.
 * 9. Düzen: 320 px ve 1280 px'te yatay taşma yok, dokunmatik hedefler en az 44 px; İngilizce şubede Türkçe harf yok.
 * 10. Yarım kalan açma: sunucu belgeyi yazar, yanıt telefona ulaşmaz; kişi formdan çıkıp dönünce, sayfayı yenileyince ya da
 *     yanıt ikinci kez kaybolunca aynı bilgilerle yeniden açar: ilk belgesi gelir, ikinci belge açılmaz (320, 390, 1280 px).
 *
 *   createdb lm_malkabul_e2e
 *   DATABASE_URL=postgres://localhost/lm_malkabul_e2e npm run build        # göçler ve başlangıç verisi (yerel)
 *   E2E_DATABASE_URL=postgres://localhost/lm_malkabul_e2e npx tsx scripts/magaza-mal-kabul-e2e.ts
 *
 * Seçenekler (ortam): E2E_PORT (3919), E2E_EKRAN (ekran görüntülerinin klasörü; verilmezse alınmaz; tam sayfa görüntü
 * telefonun pointer: coarse öykünmesini düşürür, 44 px denetimi için görüntüsüz koşun). Playwright panelin
 * bağımlılığı değil: projede yoksa NODE_PATH'teki kurulum kullanılır. Saf kurallar tests/magaza-mal-kabul.test.ts, eylemler
 * ve uçlar tests/magaza-mal-kabul-db.test.ts.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import postgres from "postgres";

import { yalnizBuAdres } from "../src/server/db/adres";
import { isLocalDbUrl } from "./test-db";

const root = process.cwd();
const yukle = createRequire(join(root, "package.json"));

const DB_URL = process.env.E2E_DATABASE_URL?.trim();
const PORT = Number(process.env.E2E_PORT ?? 3919);
const BASE = `http://localhost:${PORT}`;
const EKRAN = process.env.E2E_EKRAN?.trim() || null;
const SUBE = "e2e-malkabul";
const KASA = "KASA-e2e-malkabul";
const MK_YOLU = "/panel/magaza/mal-kabul";
const CIKIS_YOLU = "/panel/magaza/stok-cikisi";
const EPOSTALAR = ["e2e-mk-mudur@ornek.test", "e2e-mk-personel@ornek.test", "e2e-mk-personel2@ornek.test", "e2e-mk-tuzla@ornek.test"];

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
interface Yonlendirme {
  request(): { method(): string };
  /** İsteği sunucuya yollar, yanıtı sayfaya vermez */
  fetch(): Promise<unknown>;
  fulfill(o: { response: unknown }): Promise<void>;
  abort(): Promise<void>;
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
  getByRole(rol: string, o: Record<string, unknown>): { click(): Promise<void>; first(): { click(): Promise<void> } };
  keyboard: { type(t: string, o?: { delay?: number }): Promise<void>; press(k: string): Promise<void> };
  fill(s: string, v: string): Promise<void>;
  setViewportSize(o: { width: number; height: number }): Promise<void>;
  screenshot(o: Record<string, unknown>): Promise<unknown>;
  route(desen: string, f: (r: Yonlendirme) => void | Promise<void>): Promise<void>;
  unroute(desen: string): Promise<void>;
  on(olay: "pageerror", f: (e: Error) => void): void;
  $$(s: string): Promise<Oge[]>;
  close(): Promise<void>;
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

// ── Yardımcılar ────────────────────────────────────────────────────────────────────────────────────────────────────

const hatalar: string[] = [];
function denetle(kosul: unknown, metin: string): void {
  if (kosul) console.log(`  ✓ ${metin}`);
  else {
    console.log(`  ✗ ${metin}`);
    hatalar.push(metin);
  }
}

function ean13(govde12: string): string {
  let t = 0;
  for (let i = 0; i < 12; i++) t += Number(govde12[i]) * (i % 2 ? 3 : 1);
  return govde12 + String((10 - (t % 10)) % 10);
}
const barkodOf = (i: number) => ean13(`629${String(i).padStart(9, "0")}`);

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
  role: "manager" | "staff";
  sv: number;
}

async function hazirla(sql: postgres.Sql): Promise<{ mudur: Kisi; personel: Kisi; personel2: Kisi; tuzla: Kisi; urun: Map<string, number> }> {
  const belgeler = sql`SELECT id FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM magaza_stok_cihazlari WHERE belge_id IN (${belgeler})`;
  await sql`DELETE FROM magaza_stok_belge_satirlari WHERE belge_id IN (${belgeler})`;
  await sql`DELETE FROM magaza_stok_okutmalari WHERE belge_id IN (${belgeler})`;
  await sql`DELETE FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM magaza_stok_ozetleri WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM perakende_urunler WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM branch_settings WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM users WHERE email IN ${sql(EPOSTALAR)}`;
  await sql`DELETE FROM branches WHERE id = ${SUBE}`;
  await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order, country, currency, business_type, sector, locale, features)
            VALUES (${SUBE}, 'Kilimani E2E', 'fiziksel', 'asilpos', true, 42, 'KE', 'KES', 'perakende', 'ev_yasam', 'en', ${sql.array(["barkod", "varyant", "stok", "malkabul", "sayim"])})`;
  // Tuzla (kafe): başlangıç verisinde yoksa eklenir (yalnız bu yerel veritabanı)
  await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order, country, currency, business_type, locale, features)
            VALUES ('tuzla', 'Tuzla', 'fiziksel', 'asilpos', true, 0, 'TR', 'TRY', 'kafe', 'tr', ${sql.array(["siparis", "garson"])}) ON CONFLICT (id) DO NOTHING`;
  const kisi = async (name: string, email: string, role: Kisi["role"], sube = SUBE): Promise<Kisi> => {
    const [r] = await sql<{ id: number; session_version: number }[]>`
      INSERT INTO users (name, email, role, branch_id, password_hash) VALUES (${name}, ${email}, ${role}, ${sube}, 'x') RETURNING id, session_version`;
    return { id: r.id, name, role, sv: r.session_version };
  };
  const mudur = await kisi("Wanjiru", EPOSTALAR[0], "manager");
  const personel = await kisi("Otieno", EPOSTALAR[1], "staff");
  const personel2 = await kisi("Kamau", EPOSTALAR[2], "staff");
  const tuzla = await kisi("Ayşe", EPOSTALAR[3], "manager", "tuzla");
  const adlar = ["Duvet Cover Beige", "Duvet Cover Grey", "Pillow Case White", "Bath Towel Blue", "Cushion Cover Rust", "Table Runner Linen"];
  const satirlar = Array.from({ length: 30 }, (_, i) => ({
    branch_id: SUBE,
    ad: `${adlar[i % adlar.length]} ${i + 1}`,
    barkod: barkodOf(i + 1),
    kategori_yolu: "Bedroom > Bed Linen",
    satis_birimi: "adet",
    fiyat: 1_990_00 + i,
  }));
  const ids = await sql<{ id: number; barkod: string }[]>`INSERT INTO perakende_urunler ${sql(satirlar)} RETURNING id, barkod`;
  return { mudur, personel, personel2, tuzla, urun: new Map(ids.map((x) => [x.barkod, x.id])) };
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

async function oturumlu(tarayici: Tarayici, imzala: (k: Kisi) => Promise<string>, cerez: string, k: Kisi, o: Record<string, unknown>): Promise<{ baglam: Baglam; sayfa: Sayfa }> {
  const baglam = await tarayici.newContext(o);
  const guvenli = cerez.startsWith("__Host-");
  await baglam.addCookies([{ name: cerez, value: await imzala(k), url: guvenli ? BASE.replace(/^http:/, "https:") : BASE, httpOnly: true, secure: guvenli, sameSite: "Lax" }]);
  const sayfa = await baglam.newPage();
  sayfa.on("pageerror", (e) => hatalar.push(`sayfa hatası (${k.name}): ${e.message}`));
  return { baglam, sayfa };
}

/** Okuyucu gibi: karakterler ve Enter; satır çizilene kadar */
async function okut(sayfa: Sayfa, kod: string): Promise<void> {
  const once = await sayfa.evaluate(() => window.__sayimCizim?.length ?? 0);
  await sayfa.keyboard.type(kod, { delay: 5 });
  await sayfa.keyboard.press("Enter");
  await sayfa.waitForFunction((n) => (window.__sayimCizim?.length ?? 0) > n, once, { timeout: 10_000 });
}

async function bekleyen(sayfa: Sayfa): Promise<number> {
  return sayfa.evaluate(() => Number(document.querySelector("[data-kuyruk]")?.getAttribute("data-bekleyen") ?? -1));
}

/** Yatay taşma yok; ana içerikteki ve açık penceredeki görünür hedefler en az 44 px (dokunmatikte) */
async function duzen(sayfa: Sayfa, ad: string, dokunmatik = true): Promise<void> {
  const d = await sayfa.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  denetle(d.sw <= d.cw, `${ad}: yatay taşma yok (${d.sw} / ${d.cw} px)`);
  if (!dokunmatik) return;
  const kucuk: string[] = [];
  const pencere = await sayfa.evaluate(() => !!document.querySelector("dialog[open]"));
  if (pencere) {
    // Telefonda pencere alttan kayarak gelir: yeri iki ölçümde aynı kalana kadar
    await bekle(
      async () => {
        const once = await sayfa.evaluate(() => document.querySelector("dialog[open]")!.getBoundingClientRect().top);
        await new Promise((r) => setTimeout(r, 250));
        return once === (await sayfa.evaluate(() => document.querySelector("dialog[open]")!.getBoundingClientRect().top));
      },
      5_000,
      "pencere yerine oturmadı",
    );
  }
  const alan = pencere ? ["dialog[open]"] : ["[data-sayim-ekrani]", "[data-fis-belgesi]", "[data-fis-listesi]", "[data-fis-ac-formu]", "[data-fis-eylemleri-ekran]"];
  const hedef = [...alan.flatMap((a) => [`${a} button`, `${a} a`, `${a} input:not([type=hidden]):not([type=radio]):not([type=checkbox])`, `${a} textarea`, `${a} label:has(input[type=radio])`, `${a} label:has(input[type=checkbox])`]), ...(pencere ? [] : ["main [data-fis-yeni]"])].join(", ");
  for (const o of await sayfa.$$(hedef)) {
    if (!(await o.isVisible())) continue;
    const k = await o.boundingBox();
    if (k && k.width > 0 && (k.height < 43.5 || k.width < 43.5)) kucuk.push(`${await o.evaluate((e) => e.getAttribute("aria-label") ?? e.textContent?.trim().slice(0, 20) ?? e.tagName)} ${Math.round(k.width)}x${Math.round(k.height)}`);
  }
  const kaba = kucuk.length ? await sayfa.evaluate(() => `pointer:coarse=${matchMedia("(pointer: coarse)").matches}`) : "";
  denetle(kucuk.length === 0, `${ad}: dokunmatik hedefler en az 44 px${kucuk.length ? ` (küçük: ${kucuk.join(", ")}; ${kaba})` : ""}`);
}

async function ingilizce(sayfa: Sayfa, ad: string): Promise<void> {
  const metin = await sayfa.evaluate(() => [...document.querySelectorAll("main [lang='en'], dialog[open]")].map((x) => x.textContent ?? "").join(" "));
  const tr = metin.match(/[çğışöüÇĞİŞÖÜ]/g);
  denetle(metin.length > 20 && !tr, `${ad}: şubenin dilinde (İngilizce), Türkçe harf yok${tr ? ` (${tr.join("")})` : ""}`);
}

async function ekran(sayfa: Sayfa, ad: string): Promise<void> {
  if (!EKRAN) return;
  await sayfa.screenshot({ path: join(EKRAN, `${ad}.png`), fullPage: true });
}

/** Kutudan çık: okuyucunun tuşları okutma ekranına gitsin */
async function birak(sayfa: Sayfa): Promise<void> {
  await sayfa.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

const metinOf = (sayfa: Sayfa, s: string) => sayfa.evaluate((x) => document.querySelector(x)?.textContent ?? "", s);
const varMi = (sayfa: Sayfa, s: string) => sayfa.evaluate((x) => !!document.querySelector(x), s);

async function main() {
  if (!DB_URL) {
    console.error("E2E_DATABASE_URL tanımlı değil (bu bilgisayardaki, göçleri uygulanmış bir veritabanı).");
    process.exit(2);
  }
  if (!isLocalDbUrl(DB_URL)) {
    console.error("E2E_DATABASE_URL bu bilgisayardaki bir Postgres olmalı: deneme şube, kişi ve ürün yazar.");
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

  // Oturum imzası ve şubenin kasa anahtarı: sunucuyla aynı (rastgele, yazdırılmaz) anahtarlar
  const AUTH_SECRET = randomBytes(36).toString("base64url");
  const KASA_ANAHTARI = randomBytes(32).toString("base64url");
  Object.assign(process.env, { AUTH_SECRET, NODE_ENV: "production", ...yalnizBuAdres(DB_URL) });
  const req = createRequire(join(root, "scripts/x.js"));
  const sOnly = req.resolve("server-only");
  req.cache[sOnly] = { id: sOnly, filename: sOnly, loaded: true, exports: {} } as unknown as NodeJS.Module;
  const session = (await import("../src/server/auth/session")) as typeof import("../src/server/auth/session");
  const { signedHeaders } = await import("../src/lib/karaoke/signature");
  const { ASILPOS_GROUP } = await import("../src/lib/branch-settings/groups");
  const imzala = (k: Kisi) => session.signSession({ sub: String(k.id), name: k.name, role: k.role, sv: k.sv });

  const sql = postgres(DB_URL, { max: 2, onnotice: () => {} });
  const env = { ...yalnizBuAdres(DB_URL), AUTH_SECRET, ADMIN_2FA_OPTIONAL: "1" };
  let sunucu: ChildProcess | null = null;
  const tarayici = await pw.chromium.launch();

  /** Kasanın imzalı isteği (KP-46b): testlerin imza yardımcısıyla */
  const kasa = async (yol: string, govde?: unknown, sorgu?: Record<string, string>) => {
    const u = new URL(`${BASE}${yol}`);
    for (const [k, v] of Object.entries(sorgu ?? {})) u.searchParams.set(k, v);
    const metin = govde === undefined ? "" : JSON.stringify(govde);
    const yontem = govde === undefined ? "GET" : "POST";
    const h = signedHeaders(KASA_ANAHTARI, yontem, u, metin, Date.now());
    const r = await fetch(u, { method: yontem, headers: { ...h, ...(yontem === "POST" ? { "content-type": "application/json" } : {}) }, ...(yontem === "POST" ? { body: metin } : {}) });
    return { durum: r.status, govde: (await r.json().catch(() => null)) as Record<string, unknown> | null };
  };
  const belgeOku = async (id: number) => (await sql<{ durum: string; surum: number }[]>`SELECT durum, surum FROM magaza_stok_belgeleri WHERE id = ${id}`)[0];
  /** Kasa listeyi çeker; belgenin listede olup olmadığı ve sürümü */
  const kasaListesi = async () => {
    const r = await kasa("/api/panel/pos/stok/belgeler", undefined, { sube: SUBE, kasa: KASA, v: "1" });
    return { durum: r.durum, belgeler: ((r.govde?.belgeler as { id: number; tur: string; surum: number }[] | undefined) ?? []).map((x) => ({ id: x.id, tur: x.tur, surum: x.surum })) };
  };
  const uygula = (belge: number, surum: number, uygulanan: [number, number][], uygulanmayan: [number, string][] = [], egitim = false) =>
    kasa("/api/panel/pos/stok/belge/uygulandi", { v: 1, sube: SUBE, kasa: KASA, anahtar: randomUUID(), belge, surum, egitim, an: new Date().toISOString(), uygulanan, uygulanmayan });
  const toplamlar = async (belge: number) =>
    new Map((await sql<{ urun_id: number; n: number }[]>`SELECT urun_id, sum(adet)::int AS n FROM magaza_stok_okutmalari WHERE belge_id = ${belge} AND urun_id IS NOT NULL GROUP BY urun_id`).map((x) => [x.urun_id, x.n]));

  try {
    console.log("Veri: şube, dört kişi, 30 ürün, kasanın anahtarı");
    const { mudur, personel, personel2, tuzla, urun } = await hazirla(sql);
    const { putBranchSetting } = await import("../src/server/branch-settings");
    const db = (await import("../src/server/db")).getDb();
    await db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, SUBE, { secret: KASA_ANAHTARI }, "e2e"));
    sunucu = sunucuyuAc(env);
    await bekle(async () => (await fetch(`${BASE}/giris`, { redirect: "manual" })).status < 500, 60_000, "sunucu açılmadı");
    console.log(`Sunucu ${BASE}, Chromium ${tarayici.version()}`);
    const id = (i: number) => urun.get(barkodOf(i))!;

    // 1. Personel mal kabul açar (320 px)
    console.log("1. Mal kabul aç (personel, 320 px)");
    const p = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, personel, TELEFON(320, 640));
    await p.sayfa.goto(`${BASE}${MK_YOLU}`, { waitUntil: "networkidle" });
    denetle(/No goods receipts yet/.test(await metinOf(p.sayfa, "main")), "boş liste İngilizce");
    await duzen(p.sayfa, "Mal kabul listesi (boş) 320 px");
    await p.sayfa.click("main [data-fis-yeni]");
    await p.sayfa.waitForURL(/\/panel\/magaza\/mal-kabul\/yeni$/);
    await p.sayfa.waitForSelector("[data-fis-ac-formu]");
    await p.sayfa.click("[data-fis-ac-formu] input[value='tedarikci']");
    await p.sayfa.fill("[data-belge-no]", "INV-0042");
    await duzen(p.sayfa, "Mal kabul aç formu 320 px");
    await ingilizce(p.sayfa, "Mal kabul aç formu");
    await ekran(p.sayfa, "mk-form-320");
    await p.sayfa.click("[data-fis-ac]");
    await p.sayfa.waitForSelector("#fis-tedarikci-hata");
    denetle((await metinOf(p.sayfa, "#fis-tedarikci-hata")) === "Enter the supplier's name", "tedarikçinin adı yazılmadan açılmaz (istemci)");
    const kutular = await p.sayfa.evaluate(() => ["#fis-belge-no", "#fis-tedarikci", "#fis-not"].map((s) => !!document.querySelector(s)?.closest("[data-barkod-yok]")));
    denetle(kutular.every(Boolean), `belge no, tedarikçi ve not kutuları okutma saymaz (${JSON.stringify(kutular)})`);
    await p.sayfa.fill("[data-tedarikci]", "Acme Textiles");
    await p.sayfa.click("[data-fis-ac]");
    await p.sayfa.waitForURL(/\/panel\/magaza\/mal-kabul\/\d+$/, { timeout: 20_000 });
    const mk = Number(/(\d+)$/.exec(p.sayfa.url())![1]);
    await p.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
    const altSatir = await metinOf(p.sayfa, "main");
    denetle(/Supplier · Document no: INV-0042 · Supplier: Acme Textiles/.test(altSatir), "belgenin başlığı kaynak, numara ve tedarikçiyle");
    denetle(!(await varMi(p.sayfa, "[data-sayim-ekrani] input[data-bolum]")), "mal kabulde bölüm etiketi yok");

    // 2. Okuyucu: aynı kod art arda; bilinmeyen barkod Tamamla'yı durdurur; geri alınır
    console.log("2. Okutma, bilinmeyen barkod ve geri alma");
    await birak(p.sayfa);
    for (const kod of [barkodOf(1), barkodOf(1), barkodOf(1), barkodOf(2), ean13("400000000123")]) await okut(p.sayfa, kod);
    await bekle(async () => (await bekleyen(p.sayfa)) === 0, 15_000, "personelin kuyruğu").catch(() => {});
    const t1 = await toplamlar(mk);
    denetle(t1.get(id(1)) === 3 && t1.get(id(2)) === 1, `aynı kod art arda: adet arttı (${t1.get(id(1))}, ${t1.get(id(2))})`);
    await p.sayfa.waitForSelector("[data-fis-engelleri]");
    const engel = await metinOf(p.sayfa, "[data-fis-engelleri]");
    denetle(/Can't be completed/.test(engel) && /isn't in the catalogue/i.test(engel), `bilinmeyen barkod Tamamla'yı neden durdurduğuyla ("${engel.slice(0, 120)}")`);
    const satirIsareti = await metinOf(p.sayfa, "[data-tamamla-engeli]");
    denetle(/Not in the catalogue: blocks Complete/.test(satirIsareti), `satırda bilinmeyen ayrı işaretli ("${satirIsareti}")`);
    await duzen(p.sayfa, "Mal kabul okutma ekranı 320 px");
    await ingilizce(p.sayfa, "Mal kabul okutma ekranı");
    await ekran(p.sayfa, "mk-okutma-320");
    await p.sayfa.click("[data-fis-eylemleri-ekran] [data-fis-tamamla]");
    await p.sayfa.waitForSelector("[data-tamamla-engelleri] [data-engel='bilinmeyen']", { timeout: 15_000 });
    const kapali = await p.sayfa.evaluate(() => (document.querySelector("[data-tamamla-onay]") as HTMLButtonElement | null)?.disabled ?? null);
    denetle(kapali === true, "pencerede bilinmeyen barkod varken Tamamla kapalı");
    await duzen(p.sayfa, "Tamamla penceresi (engelli) 320 px");
    await ingilizce(p.sayfa, "Tamamla penceresi (engelli)");
    await ekran(p.sayfa, "mk-tamamla-engel-320");
    await p.sayfa.keyboard.press("Escape");
    await bekle(async () => !(await varMi(p.sayfa, "dialog[open]")), 5_000, "pencere kapandı");
    await p.sayfa.getByRole("button", { name: "Undo last scan" }).click();
    await bekle(async () => !(await varMi(p.sayfa, "[data-fis-engelleri]")), 10_000, "engel kalktı").catch(() => {});
    await bekle(async () => (await bekleyen(p.sayfa)) === 0, 15_000, "geri alma gitti").catch(() => {});
    denetle(!(await varMi(p.sayfa, "[data-fis-engelleri]")), "son okutma geri alınınca engel kalktı");

    // 3. İkinci telefon: gönderimin ortasında bağlantısı kopar; Tamamla onu adıyla uyarır
    console.log("3. İkinci telefon ve Tamamla");
    const k = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, personel2, TELEFON(390, 844));
    await k.sayfa.goto(`${BASE}${MK_YOLU}/${mk}`, { waitUntil: "networkidle" });
    await k.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
    await birak(k.sayfa);
    await okut(k.sayfa, barkodOf(3));
    await bekle(async () => (await bekleyen(k.sayfa)) === 0, 15_000, "Kamau'nun ilk okutması").catch(() => {});
    await k.baglam.setOffline(true);
    await okut(k.sayfa, barkodOf(4));
    await okut(k.sayfa, barkodOf(5));
    await k.sayfa.getByRole("button", { name: "Change quantity" }).first().click();
    await k.sayfa.waitForSelector("[data-sayim-ekrani] form input[inputmode='numeric']");
    await k.sayfa.fill("[data-sayim-ekrani] form input[inputmode='numeric']", "2");
    await k.sayfa.keyboard.press("Enter");
    await okut(k.sayfa, barkodOf(6));
    await bekle(async () => (await bekleyen(k.sayfa)) === 4, 10_000, "Kamau'nun kuyruğu").catch(() => {});
    let gecti = 0;
    const OLAY_UCU = "**/api/magaza/sayim/olaylar";
    await k.sayfa.route(OLAY_UCU, (r) => {
      if (gecti++ === 0) void r.continue();
      else void r.abort();
    });
    await k.baglam.setOffline(false);
    await k.sayfa.evaluate(() => window.dispatchEvent(new Event("online")));
    await bekle(async () => gecti >= 2, 15_000, "Kamau'nun ilk gönderimi").catch(() => {});
    const kuyrukta = (await sql<{ kuyrukta: number | null }[]>`SELECT kuyrukta FROM magaza_stok_cihazlari WHERE belge_id = ${mk} AND kisi_id = ${personel2.id}`)[0]?.kuyrukta;
    denetle(kuyrukta != null && kuyrukta > 0, `Kamau'nun telefonu kuyruğunu bildirdi (kuyrukta ${kuyrukta})`);

    await p.sayfa.click("[data-fis-eylemleri-ekran] [data-fis-tamamla]");
    await p.sayfa.waitForSelector("[data-tamamla-ozeti]", { timeout: 15_000 });
    const ozet = await metinOf(p.sayfa, "[data-tamamla-ozeti]");
    denetle(/products?, \d+ units in total/.test(ozet), `pencere özeti ürün ve toplam adetle ("${ozet}")`);
    const uyari = await metinOf(p.sayfa, "[data-geride-kalan]");
    denetle(/Kamau \(.+\) may still be scanning/.test(uyari), `Tamamla başka telefonun bekleyenini adıyla söyler ("${uyari.slice(0, 120)}")`);
    const aciklama = await metinOf(p.sayfa, "dialog[open]");
    denetle(/goes to the till\. A manager can withdraw it until the till applies it/.test(aciklama), "pencere kasaya gittiğini ve geri çekilebildiğini söyler");
    // Fişte geç gelen okutma yazılmaz: sayımın "yine de bitirebilirsiniz, geç gelen yazılır" notu yok; uyarı ve ek onay var
    denetle(!/late scans are recorded/.test(aciklama), "pencere geç gelen okutmanın yazılacağını söylemez");
    const gecKalan = await metinOf(p.sayfa, "[data-gec-kalan]");
    denetle(/scans that haven't been sent yet won't be added to this document/.test(gecKalan), `gönderilmemiş okutmanın yazılmayacağı söylenir ("${gecKalan.slice(0, 120)}")`);
    const onayDurumu = () => p.sayfa.evaluate(() => (document.querySelector("[data-tamamla-onay]") as HTMLButtonElement | null)?.disabled);
    denetle((await onayDurumu()) === true, "geride okutan varken onay kutusu işaretlenmeden Tamamla kapalı");
    await duzen(p.sayfa, "Tamamla penceresi 320 px");
    await ingilizce(p.sayfa, "Tamamla penceresi");
    await ekran(p.sayfa, "mk-tamamla-320");
    await p.sayfa.click("[data-gec-kalan-onay]");
    denetle((await onayDurumu()) === false, "onay kutusundan sonra Tamamla açık (engellemez)");
    await p.sayfa.click("[data-tamamla-onay]");
    // Kasa bağlanmadığından pencere kasanın uyarısıyla kalabilir: kapatılır
    await bekle(async () => (await belgeOku(mk)).durum === "onaylandi", 20_000, "mal kabul tamamlandı");
    if (await varMi(p.sayfa, "[data-kasa-uyarisi-kapat]")) {
      denetle(/still been saved|saved/i.test(await metinOf(p.sayfa, "[data-tamamla-kasa-uyarisi]")), "kasa bağlı değil: belge yine kaydedildi uyarısı");
      await p.sayfa.click("[data-kasa-uyarisi-kapat]");
    }
    await p.sayfa.waitForSelector("[data-fis-belgesi][data-durum='onaylandi']", { timeout: 20_000 });
    denetle((await metinOf(p.sayfa, "[data-durum-metni]")) === "Completed and on its way to the till", "durum: tamamlandı, kasaya gidiyor");
    denetle(!(await varMi(p.sayfa, "[data-sayim-ekrani]")), "tamamlanınca okutma kutusu kapandı");
    await duzen(p.sayfa, "Mal kabul (kasaya gidiyor) 320 px");
    await ingilizce(p.sayfa, "Mal kabul (kasaya gidiyor)");
    await k.sayfa.unroute(OLAY_UCU);

    // Kamau'nun kuyruğu kapanmış belgeye gider: reddedilir; fişin ekranında nedeniyle, kaldırılabilir; bağlantı aynı sayfaya dönmez
    console.log("3b. Kapanmış mal kabule geç gelen okutmalar");
    await k.sayfa.evaluate(() => window.dispatchEvent(new Event("online")));
    await bekle(async () => (await bekleyen(k.sayfa)) === 0, 20_000, "Kamau'nun kuyruğu gönderildi").catch(() => {});
    await k.sayfa.goto(`${BASE}${MK_YOLU}/${mk}`, { waitUntil: "networkidle" });
    await k.sayfa.waitForSelector("[data-fis-belgesi] [data-reddedilenler]", { timeout: 20_000 }).catch(() => {});
    const red = await metinOf(k.sayfa, "[data-reddedilenler]");
    denetle(/The goods receipt is closed/.test(red) && /Clear list/.test(red), `kapanmış fişte yazılmayan okutmalar nedeniyle ("${red.slice(0, 140)}")`);
    const kendiBaglanti = await k.sayfa.evaluate((y) => [...document.querySelectorAll("[data-telefondaki-kuyruklar] a[href]")].some((a) => a.getAttribute("href") === y), `${MK_YOLU}/${mk}`);
    denetle(!kendiBaglanti, "telefondaki kuyruk bulunulan belgeye bağlantı vermez");
    await duzen(k.sayfa, "Kapanmış mal kabul, yazılmayan okutmalar 390 px");
    await ingilizce(k.sayfa, "Kapanmış mal kabul, yazılmayan okutmalar");
    await ekran(k.sayfa, "mk-reddedilen-390");
    await k.sayfa.click("[data-listeden-kaldir]");
    await bekle(async () => !(await varMi(k.sayfa, "[data-telefondaki-kuyruklar]")), 10_000, "liste temizlendi").catch(() => {});
    denetle(!(await varMi(k.sayfa, "[data-telefondaki-kuyruklar]")), "Listeden kaldır: telefondaki uyarı kalktı");
    await k.sayfa.goto(`${BASE}${MK_YOLU}`, { waitUntil: "networkidle" });
    await new Promise((r) => setTimeout(r, 800));
    denetle(!(await varMi(k.sayfa, "[data-telefondaki-kuyruklar]")), "listede de uyarı yok");

    // 4. Kasa listeyi çeker ve uygular
    console.log("4. Kasa (imzalı uç): liste ve uygulandı");
    const liste = await kasaListesi();
    const giden = liste.belgeler.find((x) => x.id === mk);
    denetle(liste.durum === 200 && giden?.tur === "mal_kabul", `kasanın listesinde mal kabul (${liste.durum} ${JSON.stringify(liste.belgeler)})`);
    const uyg = await uygula(mk, giden?.surum ?? 0, [[id(1), 3]], [[id(2), "urun_yok"]]);
    denetle(uyg.durum === 200, `kasa uyguladı (${uyg.durum} ${JSON.stringify(uyg.govde)})`);
    await p.sayfa.reload({ waitUntil: "networkidle" });
    await p.sayfa.waitForSelector("[data-fis-belgesi][data-durum='uygulandi']");
    const kart = await metinOf(p.sayfa, "[data-durum-karti]");
    denetle(/The till applied it/.test(kart) && /can't be withdrawn/.test(kart), `uygulandı, geri çekilemez ("${kart.slice(0, 120)}")`);
    const uygulanmayan = await metinOf(p.sayfa, "[data-uygulanmayanlar]");
    denetle(/Duvet Cover Grey 2/.test(uygulanmayan) && /Not on the till/.test(uygulanmayan), `uygulanmayan satır nedeniyle ("${uygulanmayan.slice(0, 100)}")`);
    denetle(!(await varMi(p.sayfa, "[data-eylem='geri_cek']")), "uygulanmış belgede Geri çek yok");
    await duzen(p.sayfa, "Mal kabul (uygulandı) 320 px");
    await ingilizce(p.sayfa, "Mal kabul (uygulandı)");
    await ekran(p.sayfa, "mk-uygulandi-320");

    // 5. Aynı fatura numarası: uyarır, engellemez
    console.log("5. Aynı belge numarası");
    await p.sayfa.goto(`${BASE}${MK_YOLU}/yeni`, { waitUntil: "networkidle" });
    await p.sayfa.click("[data-fis-ac-formu] input[value='tedarikci']");
    await p.sayfa.fill("[data-belge-no]", "inv 0042");
    await p.sayfa.fill("[data-tedarikci]", "Acme Textiles");
    await p.sayfa.click("[data-fis-ac]");
    await p.sayfa.waitForSelector("[data-ayni-belge-no]");
    const ayni = await metinOf(p.sayfa, "[data-ayni-belge-no]");
    denetle(new RegExp(`#${mk}`).test(ayni) && /Start anyway/.test(ayni), `aynı numaralı mal kabul uyarısı ("${ayni.slice(0, 140)}")`);
    await duzen(p.sayfa, "Aynı belge no uyarısı 320 px");
    await ingilizce(p.sayfa, "Aynı belge no uyarısı");
    await p.sayfa.click("[data-yine-de-ac]");
    await p.sayfa.waitForURL(/\/panel\/magaza\/mal-kabul\/\d+$/, { timeout: 20_000 });
    const mk2 = Number(/(\d+)$/.exec(p.sayfa.url())![1]);
    denetle(mk2 !== mk && (await varMi(p.sayfa, "[data-ayni-belge-no]")), "yine de açıldı; belgede de uyarı");

    // 6. Stok çıkışı: personel hazırlar, tamamlayamaz; müdür tamamlar
    console.log("6. Stok çıkışı");
    await p.sayfa.goto(`${BASE}${CIKIS_YOLU}/yeni`, { waitUntil: "networkidle" });
    await p.sayfa.click("[data-fis-ac-formu] input[value='kayip']");
    await p.sayfa.click("[data-fis-ac]");
    await p.sayfa.waitForSelector("#fis-not-hata");
    denetle(/missing/i.test(await metinOf(p.sayfa, "#fis-not-hata")), "kayıpta not zorunlu");
    await p.sayfa.click("[data-fis-ac-formu] input[value='hasar']");
    await duzen(p.sayfa, "Stok çıkışı formu 320 px");
    await ingilizce(p.sayfa, "Stok çıkışı formu");
    await p.sayfa.click("[data-fis-ac]");
    await p.sayfa.waitForURL(/\/panel\/magaza\/stok-cikisi\/\d+$/, { timeout: 20_000 });
    const cikis = Number(/(\d+)$/.exec(p.sayfa.url())![1]);
    await p.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
    await birak(p.sayfa);
    await okut(p.sayfa, barkodOf(7));
    await okut(p.sayfa, barkodOf(7));
    await bekle(async () => (await bekleyen(p.sayfa)) === 0, 15_000, "çıkışın kuyruğu").catch(() => {});
    denetle(!(await varMi(p.sayfa, "[data-fis-tamamla]")) && /manager completes/i.test(await metinOf(p.sayfa, "[data-yetkili-tamamlar]")), "personel çıkışı tamamlayamaz; yetkilinin tamamladığı yazılı");
    await duzen(p.sayfa, "Stok çıkışı okutma 320 px");
    await ingilizce(p.sayfa, "Stok çıkışı okutma");
    await ekran(p.sayfa, "cikis-okutma-320");

    const m = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, mudur, BILGISAYAR);
    await m.sayfa.goto(`${BASE}${CIKIS_YOLU}`, { waitUntil: "networkidle" });
    const rozet = await m.sayfa.evaluate((b) => document.querySelector(`[data-fis-satiri="${b}"]`)?.getAttribute("data-fis-durumu"), cikis);
    denetle(rozet === "onay_bekliyor" && /Awaiting approval/.test(await metinOf(m.sayfa, `[data-fis-satiri="${cikis}"]`)), `müdür listede "Onay bekliyor" görür (${rozet})`);
    denetle(/Damaged · Opened by Otieno/.test(await metinOf(m.sayfa, `[data-fis-satiri="${cikis}"]`)) && /1 product, 2 units/.test(await metinOf(m.sayfa, `[data-fis-satiri="${cikis}"]`)), "satır neden, açan, ürün ve adetle");
    await duzen(m.sayfa, "Stok çıkışı listesi 1280 px", false);
    await ingilizce(m.sayfa, "Stok çıkışı listesi");
    await ekran(m.sayfa, "cikis-liste-1280");
    await m.sayfa.goto(`${BASE}${CIKIS_YOLU}/${cikis}`, { waitUntil: "networkidle" });
    await m.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
    await m.sayfa.click("[data-fis-eylemleri-ekran] [data-fis-tamamla]");
    await m.sayfa.waitForSelector("[data-tamamla-ozeti]", { timeout: 15_000 });
    await ingilizce(m.sayfa, "Stok çıkışı Tamamla penceresi");
    // Personel son birkaç dakikada okuttu: "hâlâ okutuyor olabilir", ek onay kutusu
    denetle(await varMi(m.sayfa, "[data-gec-kalan-onay]"), "müdürün penceresinde personelin yakın okutması için ek onay");
    if (await varMi(m.sayfa, "[data-gec-kalan-onay]")) await m.sayfa.click("[data-gec-kalan-onay]");
    await m.sayfa.click("[data-tamamla-onay]");
    await bekle(async () => (await belgeOku(cikis)).durum === "onaylandi", 20_000, "çıkış tamamlandı");
    if (await varMi(m.sayfa, "[data-kasa-uyarisi-kapat]")) await m.sayfa.click("[data-kasa-uyarisi-kapat]");
    await m.sayfa.waitForSelector("[data-fis-belgesi][data-durum='onaylandi']", { timeout: 20_000 });
    const l2 = await kasaListesi();
    const c2 = l2.belgeler.find((x) => x.id === cikis);
    denetle(c2?.tur === "cikis", "kasanın listesinde çıkış");
    // Kasa deneme kipinde: panel "Applied in training" der, stoğun güncellendiğini söylemez
    const u2 = await uygula(cikis, c2?.surum ?? 0, [[id(7), -2]], [], true);
    denetle(u2.durum === 200, `kasa çıkışı eğitimde uyguladı (${u2.durum})`);
    await m.sayfa.reload({ waitUntil: "networkidle" });
    await m.sayfa.waitForSelector("[data-fis-belgesi][data-durum='uygulandi']");
    const egitimKart = await metinOf(m.sayfa, "[data-durum-karti]");
    denetle(/Applied in training/.test(egitimKart) && /real stock didn't change/.test(egitimKart) && !/stock is updated/.test(egitimKart), `eğitimde uygulandı ayrı ("${egitimKart.slice(0, 140)}")`);
    denetle(/training mode/.test(await metinOf(m.sayfa, "[data-egitim-notu]")), "eğitim notu");
    await m.sayfa.goto(`${BASE}${CIKIS_YOLU}`, { waitUntil: "networkidle" });
    const egitimSatir = await metinOf(m.sayfa, `[data-fis-satiri="${cikis}"]`);
    denetle(/Applied in training/.test(egitimSatir), `listede "Applied in training" ("${egitimSatir.slice(0, 80)}")`);
    await m.sayfa.goto(`${BASE}${CIKIS_YOLU}/${cikis}`, { waitUntil: "networkidle" });
    await duzen(m.sayfa, "Stok çıkışı (uygulandı) 1280 px", false);
    await ingilizce(m.sayfa, "Stok çıkışı (uygulandı)");
    await ekran(m.sayfa, "cikis-uygulandi-1280");

    // 7. Geri çekme ve iptal (müdür, 320 px)
    console.log("7. Geri çekme ve iptal");
    const mt = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, mudur, TELEFON(320, 640));
    await mt.sayfa.goto(`${BASE}${MK_YOLU}/yeni`, { waitUntil: "networkidle" });
    await mt.sayfa.click("[data-fis-ac-formu] input[value='ithalat']");
    await mt.sayfa.fill("[data-belge-no]", "24KE0007777");
    await mt.sayfa.click("[data-fis-ac]");
    await mt.sayfa.waitForURL(/\/panel\/magaza\/mal-kabul\/\d+$/, { timeout: 20_000 });
    const mk3 = Number(/(\d+)$/.exec(mt.sayfa.url())![1]);
    await mt.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
    await birak(mt.sayfa);
    await okut(mt.sayfa, barkodOf(10));
    await bekle(async () => (await bekleyen(mt.sayfa)) === 0, 15_000, "müdürün okutması").catch(() => {});
    await mt.sayfa.click("[data-fis-eylemleri-ekran] [data-fis-tamamla]");
    await mt.sayfa.waitForSelector("[data-tamamla-ozeti]", { timeout: 15_000 });
    await mt.sayfa.click("[data-tamamla-onay]");
    await bekle(async () => (await belgeOku(mk3)).durum === "onaylandi", 20_000, "üçüncü mal kabul tamamlandı");
    if (await varMi(mt.sayfa, "[data-kasa-uyarisi-kapat]")) await mt.sayfa.click("[data-kasa-uyarisi-kapat]");
    await mt.sayfa.waitForSelector("[data-fis-belgesi][data-durum='onaylandi'] [data-eylem='geri_cek']", { timeout: 20_000 });

    // Belgenin ürünü kasada yok: kasa bekletir; hangi ürün olduğu ve ne olacağı belgede, listede ve sonraki belgenin penceresinde
    const eksik = `Cushion Cover Rust ${"x".repeat(60)}`;
    await sql`UPDATE perakende_urunler SET ad = ${eksik} WHERE id = ${urun.get(barkodOf(10))!}`;
    const ozetYaz = await kasa("/api/panel/pos/stok/ozet", { v: 1, sube: SUBE, kasa: KASA, anahtar: randomUUID(), egitim: false, an: new Date().toISOString(), neden: "gun_sonu", gun: null, bakiyeler: [[urun.get(barkodOf(1))!, 3]] });
    const bekletti = await kasa("/api/panel/pos/stok/belge/durum", { v: 1, sube: SUBE, kasa: KASA, anahtar: randomUUID(), belge: mk3, surum: (await belgeOku(mk3)).surum, egitim: false, durum: "bekliyor", neden: "urun_yok", sayi: 1 });
    denetle(ozetYaz.durum === 200 && bekletti.durum === 200, `kasa ürünü olmayan belgeyi bekletti (${ozetYaz.durum}, ${bekletti.durum} ${JSON.stringify(bekletti.govde)})`);
    for (const dil of ["en", "tr"] as const) {
      await sql`UPDATE users SET locale = ${dil} WHERE id = ${mudur.id}`;
      for (const en of [320, 390, 1280]) {
        await mt.sayfa.setViewportSize({ width: en, height: 800 });
        await mt.sayfa.goto(`${BASE}${MK_YOLU}/${mk3}`, { waitUntil: "networkidle" });
        const kart = await metinOf(mt.sayfa, "[data-kasada-yok='belge']");
        denetle(
          kart.includes(eksik) && (dil === "en" ? /1 product is not on the till.*by themselves, even while the day is closed.*Refresh products.*applied by itself/ : /1 ürün kasada yok.*kendiliğinden gelir, gün kapalıyken de.*Menüyü yenile.*kendiliğinden işlenir/).test(kart),
          `${dil} ${en} px: kart ürünün adını ve ne olacağını yazar ("${kart.slice(0, 90)}")`,
        );
        await duzen(mt.sayfa, `Ürünü kasada olmayan belge ${dil} ${en} px`);
        await ekran(mt.sayfa, `kasada-yok-belge-${dil}-${en}`);
        await mt.sayfa.goto(`${BASE}${MK_YOLU}`, { waitUntil: "networkidle" });
        denetle((await metinOf(mt.sayfa, `[data-fis-satiri="${mk3}"] [data-kasa-bekliyor]`)).includes(eksik), `${dil} ${en} px: liste satırı ürünün adını yazar`);
        await duzen(mt.sayfa, `Mal kabul listesi, bekleyen belge ${dil} ${en} px`);
        await ekran(mt.sayfa, `kasada-yok-liste-${dil}-${en}`);
      }
    }
    // Aynı ürünle yeni belge: pencere önceden söyler, Tamamla açık kalır
    await mt.sayfa.goto(`${BASE}${CIKIS_YOLU}/yeni`, { waitUntil: "networkidle" });
    await mt.sayfa.click("[data-fis-ac-formu] input[value='ic_kullanim']");
    await mt.sayfa.click("[data-fis-ac]");
    await mt.sayfa.waitForURL(/\/panel\/magaza\/stok-cikisi\/\d+$/, { timeout: 20_000 });
    const eksikli = mt.sayfa.url();
    await mt.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
    await birak(mt.sayfa);
    await okut(mt.sayfa, barkodOf(10));
    await bekle(async () => (await bekleyen(mt.sayfa)) === 0, 15_000, "eksik ürünün okutması").catch(() => {});
    for (const dil of ["tr", "en"] as const) {
      await sql`UPDATE users SET locale = ${dil} WHERE id = ${mudur.id}`;
      for (const en of [1280, 390, 320]) {
        await mt.sayfa.setViewportSize({ width: en, height: 640 });
        await mt.sayfa.goto(eksikli, { waitUntil: "networkidle" });
        await mt.sayfa.click("[data-fis-eylemleri-ekran] [data-fis-tamamla]");
        await mt.sayfa.waitForSelector("[data-tamamla-ozeti]", { timeout: 15_000 });
        const uyari = await metinOf(mt.sayfa, "dialog[open] [data-kasada-yok='tamamla']");
        denetle(uyari.includes(eksik) && (dil === "en" ? /You can still complete/ : /Tamamlayabilirsiniz/).test(uyari), `${dil} ${en} px: Tamamla kasada olmayan ürünü önceden söyler ("${uyari.slice(0, 90)}")`);
        denetle(await mt.sayfa.evaluate(() => !document.querySelector<HTMLButtonElement>("[data-tamamla-onay]")!.disabled), `${dil} ${en} px: Tamamla açık`);
        await duzen(mt.sayfa, `Tamamla penceresi, kasada olmayan ürün ${dil} ${en} px`);
        await ekran(mt.sayfa, `kasada-yok-tamamla-${dil}-${en}`);
      }
    }
    await mt.sayfa.goto(`${BASE}${MK_YOLU}/${mk3}`, { waitUntil: "networkidle" });

    await mt.sayfa.click("[data-eylem='geri_cek']");
    await mt.sayfa.waitForSelector("[data-neden]");
    await duzen(mt.sayfa, "Geri çek penceresi 320 px");
    await ingilizce(mt.sayfa, "Geri çek penceresi");
    await mt.sayfa.getByRole("button", { name: "Wrong document" }).click();
    await mt.sayfa.click("[data-eylem-onay='geri_cek']");
    await mt.sayfa.waitForSelector("[data-fis-belgesi][data-durum='geri_cekildi']", { timeout: 20_000 });
    const gk = await metinOf(mt.sayfa, "[data-durum-karti]");
    denetle(/Withdrawn/.test(gk) && /Reason: Wrong document/.test(gk), `geri çekildi, nedeniyle ("${gk.slice(0, 100)}")`);
    denetle(!(await kasaListesi()).belgeler.some((x) => x.id === mk3), "geri çekilen kasanın listesinde yok");

    // İptal: listeden, taslak çıkış
    await mt.sayfa.goto(`${BASE}${CIKIS_YOLU}/yeni`, { waitUntil: "networkidle" });
    await mt.sayfa.click("[data-fis-ac-formu] input[value='ic_kullanim']");
    await mt.sayfa.click("[data-fis-ac]");
    await mt.sayfa.waitForURL(/\/panel\/magaza\/stok-cikisi\/\d+$/, { timeout: 20_000 });
    const cikis2 = Number(/(\d+)$/.exec(mt.sayfa.url())![1]);
    await mt.sayfa.goto(`${BASE}${CIKIS_YOLU}`, { waitUntil: "networkidle" });
    await duzen(mt.sayfa, "Stok çıkışı listesi 320 px");
    await ingilizce(mt.sayfa, "Stok çıkışı listesi (telefon)");
    await ekran(mt.sayfa, "cikis-liste-320");
    const iptalDugmesi = await metinOf(mt.sayfa, `[data-fis-satiri="${cikis2}"] [data-eylem='iptal']`);
    denetle(iptalDugmesi.trim() === "Cancel removal", `iptal düğmesi belgenin türüyle ("${iptalDugmesi.trim()}")`);
    await mt.sayfa.click(`[data-fis-satiri="${cikis2}"] [data-eylem='iptal']`);
    await mt.sayfa.waitForSelector("[data-neden]");
    denetle((await metinOf(mt.sayfa, "[data-eylem-onay='iptal']")).trim() === "Cancel removal", "pencerenin onay düğmesi de \"Cancel removal\"");
    await mt.sayfa.getByRole("button", { name: "Opened by mistake" }).click();
    await mt.sayfa.click("[data-eylem-onay='iptal']");
    await mt.sayfa.waitForSelector(`[data-fis-satiri="${cikis2}"][data-durum="iptal"]`, { timeout: 20_000 });
    denetle((await belgeOku(cikis2)).durum === "iptal" && /Cancelled/.test(await metinOf(mt.sayfa, `[data-fis-satiri="${cikis2}"]`)), "listeden iptal edildi, rozet iptal");
    // Personel listede yetkilinin düğmelerini görmez
    await p.sayfa.goto(`${BASE}${MK_YOLU}`, { waitUntil: "networkidle" });
    const personelDugmeleri = await p.sayfa.evaluate(() => document.querySelectorAll("[data-satir-eylemleri] [data-eylem]").length);
    denetle(personelDugmeleri === 0, "personel listede iptal ve geri çek görmez");
    await duzen(p.sayfa, "Mal kabul listesi (personel) 320 px");
    await ingilizce(p.sayfa, "Mal kabul listesi");
    await ekran(p.sayfa, "mk-liste-320");
    await m.sayfa.goto(`${BASE}${MK_YOLU}`, { waitUntil: "networkidle" });
    await duzen(m.sayfa, "Mal kabul listesi 1280 px", false);
    await ekran(m.sayfa, "mk-liste-1280");

    // 7b. Şemanın izin verdiği en uzun boşluksuz belge numarası ve tedarikçi adı: 320 px'te taşmaz, Tamamla tıklanır
    console.log("7b. Uzun belge numarası ve tedarikçi adı (320 px)");
    const uzunNo = `INV${"9".repeat(57)}`;
    const uzunAd = `Supplier${"X".repeat(112)}`;
    for (const tekrar of [false, true]) {
      await p.sayfa.goto(`${BASE}${MK_YOLU}/yeni`, { waitUntil: "networkidle" });
      await p.sayfa.click("[data-fis-ac-formu] input[value='tedarikci']");
      await p.sayfa.fill("[data-belge-no]", uzunNo);
      await p.sayfa.fill("[data-tedarikci]", uzunAd);
      await p.sayfa.click("[data-fis-ac]");
      if (tekrar) {
        await p.sayfa.waitForSelector("[data-ayni-belge-no]");
        await duzen(p.sayfa, "Aynı uzun belge no uyarısı (form) 320 px");
        await p.sayfa.click("[data-yine-de-ac]");
      }
      await p.sayfa.waitForURL(/\/panel\/magaza\/mal-kabul\/\d+$/, { timeout: 20_000 });
    }
    await p.sayfa.waitForSelector("[data-sayim-ekrani][data-sozluk='hazir']", { timeout: 30_000 });
    await duzen(p.sayfa, "Uzun belge no ve tedarikçi, belge ve aynı numara uyarısı 320 px");
    await ekran(p.sayfa, "mk-uzun-320");
    await birak(p.sayfa);
    await okut(p.sayfa, barkodOf(12));
    await bekle(async () => (await bekleyen(p.sayfa)) === 0, 15_000, "uzun belgenin okutması").catch(() => {});
    await p.sayfa.click("[data-fis-eylemleri-ekran] [data-fis-tamamla]", { timeout: 8_000 });
    await p.sayfa.waitForSelector("[data-tamamla-ozeti]", { timeout: 15_000 });
    await duzen(p.sayfa, "Uzun belgenin Tamamla penceresi 320 px");
    await p.sayfa.keyboard.press("Escape");
    await p.sayfa.goto(`${BASE}${MK_YOLU}`, { waitUntil: "networkidle" });
    await duzen(p.sayfa, "Uzun değerli mal kabul listesi 320 px");

    // 8. Zayi: perakendede kapalı, Tuzla'da açık
    console.log("8. Zayi");
    await m.sayfa.goto(`${BASE}/panel/zayi`, { waitUntil: "networkidle" });
    const zayiMagaza = await metinOf(m.sayfa, "main");
    // Kafenin "bu şubede kullanılmıyor" kartı: açık olduğu şubelere (Tuzla, Marina) düğme; giriş formu yok
    denetle(/Waste & comps is not used in this branch/.test(zayiMagaza) && !(await varMi(m.sayfa, "main form")), `mağazada Zayi kapalı, giriş formu yok ("${zayiMagaza.replace(/\s+/g, " ").slice(0, 160)}")`);
    const tz = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, tuzla, BILGISAYAR);
    await tz.sayfa.goto(`${BASE}/panel/zayi`, { waitUntil: "networkidle" });
    const zayiTuzla = await metinOf(tz.sayfa, "main");
    denetle(/Zayi & ikram/.test(zayiTuzla) && !/kullanılmıyor/.test(zayiTuzla), "Tuzla'da Zayi açık");
    // Mağazanın menüsü: Stok grubunda Mal kabul ve Stok çıkışı; Zayi yok
    const menu = await m.sayfa.evaluate(() => [...document.querySelectorAll("nav a[href]")].map((a) => a.getAttribute("href")));
    denetle(menu.includes(MK_YOLU) && menu.includes(CIKIS_YOLU) && !menu.includes("/panel/zayi"), "mağazanın menüsünde Mal kabul ve Stok çıkışı, Zayi yok");
    await tz.sayfa.goto(`${BASE}/panel`, { waitUntil: "networkidle" });
    const tuzlaMenu = await tz.sayfa.evaluate(() => [...document.querySelectorAll("nav a[href]")].map((a) => a.getAttribute("href")));
    denetle(!tuzlaMenu.some((h) => h?.startsWith("/panel/magaza")), "Tuzla'nın menüsünde mağaza ekranı yok");
    await tz.sayfa.goto(`${BASE}${MK_YOLU}`, { waitUntil: "networkidle" });
    denetle(/goods receipts are only for store branches|mal kabul yalnız mağaza şubesinde/i.test(await metinOf(tz.sayfa, "main")), "kafe şubesinde Mal kabul tek cümle");

    // 10. Sunucu belgeyi yazdı, yanıt telefona ulaşmadı: aynı bilgilerle yeniden açınca ilk belge gelir
    console.log("10. Yarım kalan açma");
    const acilanlar = async (no: string) => (await sql<{ id: number }[]>`SELECT id FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE} AND kaynak_no = ${no}`).map((x) => x.id);
    for (const [en, boy, donus] of [[320, 640, "çıkıp dönünce"], [390, 844, "sayfa yenilenince"], [1280, 900, "yanıt iki kez kaybolunca"]] as const) {
      const no = `KOPAN-${en}`;
      const y = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, personel, en === 1280 ? BILGISAYAR : TELEFON(en, boy));
      let kes = true;
      let kesilen = 0;
      await y.sayfa.route(`**${MK_YOLU}/yeni**`, async (r) => {
        if (!kes || r.request().method() !== "POST") return r.continue();
        const response = await r.fetch();
        // Belge henüz yoksa bu, belge numarasını soran istektir; o geçer
        if (!(await acilanlar(no)).length) return r.fulfill({ response });
        kesilen++;
        return r.abort();
      });
      const formu = async () => {
        await y.sayfa.goto(`${BASE}${MK_YOLU}`, { waitUntil: "networkidle" });
        await y.sayfa.click("main [data-fis-yeni]");
        await y.sayfa.waitForURL(/\/panel\/magaza\/mal-kabul\/yeni$/);
      };
      const yazVeAc = async () => {
        await y.sayfa.waitForSelector("[data-fis-ac-formu]");
        await y.sayfa.click("[data-fis-ac-formu] input[value='tedarikci']");
        await y.sayfa.fill("[data-belge-no]", no);
        await y.sayfa.fill("[data-tedarikci]", "Acme Textiles");
        await y.sayfa.click("[data-fis-ac]");
      };
      const kesilince = async (kac: number) => {
        await bekle(async () => kesilen >= kac, 15_000, `yanıt ${kac}. kez kesilmedi`);
        // Kesilen yanıttan sonra düğme yeniden basılabilir olur
        await y.sayfa.waitForSelector("[data-fis-ac]:not([disabled])", { timeout: 15_000 });
      };
      await formu();
      await yazVeAc();
      await kesilince(1);
      denetle(/\/yeni$/.test(y.sayfa.url()) && (await acilanlar(no)).length === 1, `${en} px: yanıt gelmedi, form açık, belge sunucuda`);
      await duzen(y.sayfa, `Yanıtı gelmeyen açma ${en} px`, en !== 1280);
      if (en === 390) await y.sayfa.reload({ waitUntil: "networkidle" });
      else await formu();
      if (en === 1280) {
        await yazVeAc();
        await kesilince(2);
        await formu();
      }
      kes = false;
      await yazVeAc();
      await y.sayfa.waitForURL(/\/panel\/magaza\/mal-kabul\/\d+$/, { timeout: 20_000 }).catch(() => {});
      const belgeler = await acilanlar(no);
      denetle(belgeler.length === 1 && y.sayfa.url().endsWith(`/${belgeler[0]}`), `${en} px, ${donus}: ilk belgesi geldi, ikinci belge yok (${belgeler.length} belge)`);
      await y.baglam.close();
    }

    for (const x of [p, k, m, mt, tz]) await x.baglam.close();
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
