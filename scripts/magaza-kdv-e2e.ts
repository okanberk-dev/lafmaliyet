/**
 * Mağazanın KDV'si (sahibin kararı, 14 Aralık 2026; docs/PERAKENDE-KATALOG.md §7.1, §9.2, §9.3, §9.5): gerçek tarayıcı
 * denemesi. Panelin derlenmiş hali (`next build`) kendi portunda ve kendi veritabanında açılır; Chromium (Playwright) ile:
 *
 * 1. Türk lirası mağaza (Türkçe), yönetici 1280 px: oran seçilmemişken Ürünler'in başında (başlıkla liste arasında)
 *    "Mağazanın KDV'si" kutusu; seçenekler ülkenin tablosu (önerilen %20 ilk, "ev ve yaşam ürünlerinde genellikle bu"),
 *    kendi oranı olmayan ürün sayısıyla uyarı (arşivdeki ve kendi oranı olan sayılmaz), ÖKC notu, kasa notu yok. %20 seçilince
 *    hemen kaydolur (bildirim), uyarı kalkar, kasa notu (kasanın kendi formu %10'la başlar) görünür; %10'da kasa notu kalkar;
 *    %1'de "Kasanın ürün formunda %1 seçeneği yok" notu; sayfa yenilenince seçim yerinde; seçimi kaldırmak uyarıyı geri
 *    getirir. Her seçim veritabanında (`magaza.kdv`), işlem geçmişinde "Şube ayarı" satırı (eski → yeni) ve mağazanın menü
 *    işareti bir artar. Kayıt sürerken (telefon ağı gibi 800 ms gecikmeli istekle) kutu seçilen oranı gösterir, eskisine
 *    dönmez.
 * 2. Ürün formu (Türkiye): "KDV oranı" fiyatlarla aynı ızgarada (KRA bölümünde değil); oran yokken boş seçenek "Mağaza
 *    oranı (seçilmedi)" ve alanın altında "KDV oranı boş kalan ürün kasaya gitmez" uyarısı (ipucu "mağazanın oranı geçer"
 *    demez; 320 ve 768 px'te uyarı ekranın içinde ve kesilmeden okunur, boş seçeneğin yazısı kutuya sığar: PN16), %20
 *    seçiliyken "Mağaza oranı (%20)"
 *    ve ipucu "Boş bırakırsanız mağazanın oranı geçer" (uyarı yok). Ürüne kendi %10'u verilip kaydedilir; veritabanında
 *    `vergi_kodu` 10, listede ve Ürün bul'da "KDV %10".
 * 3. Toplu işlem (Türkiye): seçili iki ürüne "KDV oranı ata" (%1; değer alanının etiketi "KDV oranı"): önizleme
 *    "(%20) → %1", uygula, veritabanı ve listede "KDV %1"; sonra boş değerle temizleme: önizleme "%1 → (%20)", veritabanında
 *    `vergi_kodu` boş.
 * 4. Şube ayarları (yönetici): mağazada "Mağazanın KDV'si" kartı, alanın etiketi "<Mağaza>: varsayılan KDV oranı" (ekranda
 *    da büyük harf), kayıtlı değer seçili; seçim bildirimle kaydolur (kayıt sürerken seçim eskisine dönmez), sayfa yeni
 *    değerle kalır (kasa notu güncellenir), yenilenince yerinde. Kenya mağazasının kartında kasanın varsayılanı (B) ve B/C/A.
 *    Kafe Tuzla'nın Şube ayarları'nda kart yok.
 * 5. Kenya mağazası (KES, İngilizce), müdür 320 px: Ürünler kutusunda B/C/A ("Not chosen: the till default (B)"), uyarı ve
 *    ÖKC notu yok; C seçilince "Products created directly on the till still start with the till default (B)" notu; listede
 *    "Tax A"; ürün formunda KDV alanı fiyatların yanında değil, KRA bölümünde ("Branch default (C)", 320 px'te kutuya sığar);
 *    İngilizce ekranda Türkçe harf yok; seçimi kaldırmak "the till default (B) applies" der. Ülkenin tablosunda olmayan
 *    kayıt (20) kullanılmaz: kutu boş, İngilizce uyarı; B seçilince uyarı kalkar.
 * 6. Yetki: mağazanın müdürü (768 px) Ürünler'de seçer (işlem geçmişinde kendi adıyla); personel Ürünler'i açamaz (Bugün'e
 *    döner, Ürün bul'da kutu yok); kafe şubesinin müdürü mağaza çereziyle de kutuyu görmez (kafe cümlesi), Kenya müdürü
 *    kendi mağazasının kutusunu görür; üçü sunucu eylemini doğrudan çağırsa da Türkiye mağazasının oranı ve işlem geçmişi
 *    değişmez; müdür Şube ayarları'nı açamaz.
 * 7. Düzen: 320 ve 768 px'te (dokunmatik) yatay taşma yok, yeni denetimler (Ürünler kutusunun seçimi, formun KDV alanı, toplu
 *    işlemin seçimleri, Şube ayarları kartının seçimi) en az 44 px ve ekranın içinde; 1280 px'te taşma yok.
 * 8. Kafe Tuzla: Ürünler ve Ürün bul tek cümle (kutu yok), kafenin Ürünler ekranında ve Şube ayarları'nda kutu ve kart yok;
 *    Tuzla ve Marina'ya `magaza.kdv` ayarı yazılmadı, Tuzla'nın menü işareti deneme boyunca oynamadı.
 *
 *   dropdb --if-exists lm_kdv_e2e && createdb lm_kdv_e2e
 *   DATABASE_URL=postgres://localhost/lm_kdv_e2e npx tsx scripts/predeploy.ts     # göçler ve başlangıç verisi (yerel)
 *   npx next build        # Turbopack (Tailwind yalnız onun yükleyicisinde: 44 px ölçümü biçimli çizimle anlamlı)
 *   NODE_PATH=<playwright'ın node_modules'ü> E2E_DATABASE_URL=postgres://localhost/lm_kdv_e2e npx tsx scripts/magaza-kdv-e2e.ts
 *
 * Seçenekler (ortam): E2E_PORT (3931), E2E_EKRAN (ekran görüntülerinin klasörü; verilmezse alınmaz). Tam sayfa görüntü
 * dokunmatik öykünmenin kaba işaretçisini (pointer: coarse) düşürebilir: görüntü o sayfadaki son ölçümden sonra alınır, 44 px
 * denetimi için görüntüsüz koşun. Playwright panelin bağımlılığı değil: projede yoksa NODE_PATH'teki kurulum kullanılır.
 * Sunucu eylemi doğrudan çağrılırken kimliği derlemenin `.next/server/server-reference-manifest.json`'ından okunur. Saf
 * kurallar tests/perakende-vergi.test.ts, veri katmanı ve kapılar tests/perakende-kasa-menu-db.test.ts ve
 * tests/magaza-yetkileri-db.test.ts.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import postgres from "postgres";

import { yalnizBuAdres } from "../src/server/db/adres";
import { isLocalDbUrl } from "./test-db";

const root = process.cwd();
const yukle = createRequire(join(root, "package.json"));

const DB_URL = process.env.E2E_DATABASE_URL?.trim();
const PORT = Number(process.env.E2E_PORT ?? 3931);
const BASE = `http://localhost:${PORT}`;
const EKRAN = process.env.E2E_EKRAN?.trim() || null;
const TRY = "e2e-kdv-try";
const KES = "e2e-kdv-kes";
const SUBELER = [TRY, KES];
const TRY_ADI = "Bornova E2E";
const KES_ADI = "Karen E2E";
const LISTE = "/panel/magaza/urunler";
const BUL = "/panel/magaza/urun-bul";
const AYAR = "magaza.kdv";
const EPOSTALAR = ["e2e-kdv-yonetici@ornek.test", "e2e-kdv-try-mudur@ornek.test", "e2e-kdv-try-personel@ornek.test", "e2e-kdv-kes-mudur@ornek.test", "e2e-kdv-tuzla-mudur@ornek.test"];
const STOKLU = ["barkod", "varyant", "stok", "malkabul", "sayim"];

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
  fill(s: string, v: string): Promise<void>;
  selectOption(s: string, v: string): Promise<unknown>;
  keyboard: { type(t: string, o?: { delay?: number }): Promise<void>; press(k: string): Promise<void> };
  screenshot(o: Record<string, unknown>): Promise<unknown>;
  on(olay: "pageerror", f: (e: Error) => void): void;
  route(url: string, f: (r: Istek) => Promise<void>): Promise<void>;
  unroute(url: string): Promise<void>;
  $$(s: string): Promise<Oge[]>;
  close(): Promise<void>;
}
interface Istek {
  request(): { method(): string };
  continue(): Promise<void>;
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

let adim = 0;
const hatalar: string[] = [];
function denetle(kosul: unknown, metin: string): void {
  adim++;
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

/** Koşul süresinde gerçekleşti mi (fırlatmaz) */
const olduMu = (sayfa: Sayfa, f: (a: unknown) => unknown, a: unknown, ms = 20_000) =>
  sayfa
    .waitForFunction(f, a, { timeout: ms })
    .then(() => true)
    .catch(() => false);

function ean13(govde12: string): string {
  let t = 0;
  for (let i = 0; i < 12; i++) t += Number(govde12[i]) * (i % 2 ? 3 : 1);
  return govde12 + String((10 - (t % 10)) % 10);
}
const barkodOf = (onek: string, i: number) => ean13(`${onek}${String(i).padStart(9, "0")}`);

type Rol = "admin" | "manager" | "staff";
interface Kisi {
  id: number;
  name: string;
  role: Rol;
  branchId: string | null;
  sv: number;
}
type KisiAdi = "yonetici" | "tryMudur" | "tryPersonel" | "kesMudur" | "tuzlaMudur";
type UrunAdi = "nevresim" | "havlu" | "perde" | "kirlent" | "paspas" | "kitap" | "duvet" | "towel";

/** Deneme mağazaları, kişiler ve ürünler; önceki koşunun izleri önce silinir (yalnız bu yerel veritabanı) */
async function hazirla(sql: postgres.Sql): Promise<{ k: Record<KisiAdi, Kisi>; u: Record<UrunAdi, number> }> {
  const belgeler = sql`SELECT id FROM magaza_stok_belgeleri WHERE branch_id IN ${sql(SUBELER)}`;
  await sql`DELETE FROM magaza_stok_cihazlari WHERE belge_id IN (${belgeler})`;
  await sql`DELETE FROM magaza_stok_belge_satirlari WHERE belge_id IN (${belgeler})`;
  await sql`DELETE FROM magaza_stok_okutmalari WHERE belge_id IN (${belgeler})`;
  await sql`DELETE FROM magaza_stok_belgeleri WHERE branch_id IN ${sql(SUBELER)}`;
  await sql`DELETE FROM perakende_urun_gecmisi WHERE branch_id IN ${sql(SUBELER)}`;
  await sql`DELETE FROM perakende_urunler WHERE branch_id IN ${sql(SUBELER)}`;
  await sql`DELETE FROM branch_settings WHERE branch_id IN ${sql(SUBELER)}`;
  await sql`DELETE FROM integration_state WHERE key IN ${sql(SUBELER.map((x) => `pos_menu:${x}`))}`;
  await sql`DELETE FROM activity_log WHERE branch_id IN ${sql(SUBELER)} OR user_id IN (SELECT id FROM users WHERE email IN ${sql(EPOSTALAR)})`;
  await sql`DELETE FROM users WHERE email IN ${sql(EPOSTALAR)}`;
  // Mağazalar: varsa alanları yeniden yazılır (başka tablolar şubeye bağlı kalmış olabilir)
  for (const [id, ad, ulke, para, dil, sira] of [
    [TRY, TRY_ADI, "TR", "TRY", "tr", 44],
    [KES, KES_ADI, "KE", "KES", "en", 45],
  ] as const) {
    await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order, country, currency, business_type, sector, locale, features)
              VALUES (${id}, ${ad}, 'fiziksel', 'asilpos', true, ${sira}, ${ulke}, ${para}, 'perakende', 'ev_yasam', ${dil}, ${sql.array(STOKLU)})
              ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, kind = EXCLUDED.kind, pos_source = EXCLUDED.pos_source, active = true,
                country = EXCLUDED.country, currency = EXCLUDED.currency, business_type = EXCLUDED.business_type, sector = EXCLUDED.sector,
                locale = EXCLUDED.locale, features = EXCLUDED.features`;
  }
  // Tuzla (kafe): başlangıç verisinde yoksa eklenir
  await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order, country, currency, business_type, locale, features)
            VALUES ('tuzla', 'Tuzla', 'fiziksel', 'asilpos', true, 0, 'TR', 'TRY', 'kafe', 'tr', ${sql.array(["siparis", "garson"])}) ON CONFLICT (id) DO NOTHING`;
  const kisi = async (name: string, email: string, role: Rol, sube: string | null): Promise<Kisi> => {
    const [r] = await sql<{ id: number; session_version: number }[]>`
      INSERT INTO users (name, email, role, branch_id, password_hash) VALUES (${name}, ${email}, ${role}, ${sube}, 'x') RETURNING id, session_version`;
    return { id: r.id, name, role, branchId: sube, sv: r.session_version };
  };
  const k: Record<KisiAdi, Kisi> = {
    yonetici: await kisi("KDV Yönetici", EPOSTALAR[0], "admin", null),
    tryMudur: await kisi("Selin", EPOSTALAR[1], "manager", TRY),
    tryPersonel: await kisi("Emre", EPOSTALAR[2], "staff", TRY),
    kesMudur: await kisi("Wanjiru", EPOSTALAR[3], "manager", KES),
    tuzlaMudur: await kisi("Ayşe", EPOSTALAR[4], "manager", "tuzla"),
  };
  // Türkiye: dört ürün kendi oranı olmadan (kasaya gitmeyenler), biri arşivde (sayılmaz), biri kendi %0'ıyla (sayılmaz)
  const tr = (i: number, ad: string, kategori: string, fiyat: number, vergi: string | null, arsiv = false) => ({
    branch_id: TRY,
    ad,
    barkod: barkodOf("869", i),
    sku: `BR-${String(i).padStart(3, "0")}`,
    kategori_yolu: kategori,
    satis_birimi: "adet",
    fiyat,
    vergi_kodu: vergi,
    arsivlendi_at: arsiv ? new Date() : null,
  });
  const ke = (i: number, ad: string, kategori: string, fiyat: number, vergi: string | null) => ({
    branch_id: KES,
    ad,
    barkod: barkodOf("629", 900 + i),
    sku: `KR-${String(i).padStart(3, "0")}`,
    kategori_yolu: kategori,
    satis_birimi: "adet",
    fiyat,
    vergi_kodu: vergi,
    arsivlendi_at: null,
  });
  const satirlar = [
    tr(1, "Nevresim Takımı Çift Kişilik", "Yatak Odası > Nevresim", 1_890_00, null),
    tr(2, "Banyo Havlusu", "Banyo > Havlu", 349_90, null),
    tr(3, "Keten Perde", "Salon > Perde", 1_250_00, null),
    tr(4, "Kırlent Kılıfı", "Salon > Kırlent", 189_00, null),
    tr(5, "Eski Paspas", "Banyo > Paspas", 99_00, null, true),
    tr(6, "Çocuk Kitabı", "Kırtasiye", 120_00, "0"),
    ke(1, "Duvet Cover", "Bedroom > Bed Linen", 4_990_00, null),
    ke(2, "Bath Towel", "Bath > Towels", 1_250_00, "A"),
  ];
  const ids = await sql<{ id: number; ad: string }[]>`INSERT INTO perakende_urunler ${sql(satirlar)} RETURNING id, ad`;
  const id = (ad: string) => ids.find((x) => x.ad === ad)!.id;
  const u: Record<UrunAdi, number> = {
    nevresim: id("Nevresim Takımı Çift Kişilik"),
    havlu: id("Banyo Havlusu"),
    perde: id("Keten Perde"),
    kirlent: id("Kırlent Kılıfı"),
    paspas: id("Eski Paspas"),
    kitap: id("Çocuk Kitabı"),
    duvet: id("Duvet Cover"),
    towel: id("Bath Towel"),
  };
  return { k, u };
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

const TELEFON = (w: number, h: number, locale = "tr-TR") => ({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale });
const BILGISAYAR = { viewport: { width: 1280, height: 900 }, locale: "tr-TR" };

/**
 * Yatay taşma yok; verilen yeni denetimler görünür, ekranın içinde ve (dokunmatikte) en az 44 px. 44 px kuralı kaba
 * işaretçide (pointer: coarse): ölçmeden önce beklenir, gelmezse ölçüm yine yapılır ve durumu satıra yazılır
 */
async function duzen(sayfa: Sayfa, ad: string, hedefler: string[], dokunmatik = true): Promise<void> {
  const d = await sayfa.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  denetle(d.sw <= d.cw, `${ad}: yatay taşma yok (${d.sw} / ${d.cw} px)`);
  if (!hedefler.length) return;
  if (dokunmatik) await sayfa.waitForFunction(() => matchMedia("(pointer: coarse)").matches, undefined, { timeout: 3_000 }).catch(() => {});
  const kucuk: string[] = [];
  const disarida: string[] = [];
  let sayi = 0;
  for (const o of await sayfa.$$(hedefler.join(", "))) {
    if (!(await o.isVisible())) continue;
    const k = await o.boundingBox();
    if (!k || k.width === 0) continue;
    sayi++;
    const isim = await o.evaluate((e) => e.getAttribute("aria-label") || e.id || e.getAttribute("data-alan") || e.tagName);
    if (k.x < -0.5 || k.x + k.width > d.cw + 0.5) disarida.push(`${isim} ${Math.round(k.x)}+${Math.round(k.width)}`);
    if (dokunmatik && (k.height < 43.5 || k.width < 43.5)) kucuk.push(`${isim} ${Math.round(k.width)}x${Math.round(k.height)}`);
  }
  denetle(sayi > 0 && disarida.length === 0, `${ad}: ${sayi} yeni denetim ekranın içinde${disarida.length ? ` (dışarıda: ${disarida.join(", ")})` : ""}`);
  if (!dokunmatik) return;
  const kaba = await sayfa.evaluate(() => `${matchMedia("(pointer: coarse)").matches}`);
  denetle(sayi > 0 && kucuk.length === 0, `${ad}: yeni denetimler en az 44 px [coarse ${kaba}]${kucuk.length ? ` (küçük: ${kucuk.join(", ")})` : ""}`);
}

async function ekran(sayfa: Sayfa, ad: string): Promise<void> {
  if (!EKRAN) return;
  await sayfa.screenshot({ path: join(EKRAN, `${ad}.png`), fullPage: true });
}

const metinOf = (sayfa: Sayfa, s: string) => sayfa.evaluate((x) => document.querySelector(x)?.textContent?.replace(/\s+/g, " ").trim() ?? "", s);
const varMi = (sayfa: Sayfa, s: string) => sayfa.evaluate((x) => !!document.querySelector(x), s);
const ozellik = (sayfa: Sayfa, s: string, a: string) => sayfa.evaluate(([x, y]) => document.querySelector(x)?.getAttribute(y) ?? null, [s, a] as [string, string]);
const degerOf = (sayfa: Sayfa, s: string) => sayfa.evaluate((x) => (document.querySelector(x) as HTMLSelectElement | HTMLInputElement | null)?.value ?? null, s);
/** Seçim kutusunun seçenekleri: [değer, yazı] */
const secenekler = (sayfa: Sayfa, s: string) =>
  sayfa.evaluate((x) => [...((document.querySelector(x) as HTMLSelectElement | null)?.options ?? [])].map((o) => [o.value, o.textContent?.trim() ?? ""]), s);
/**
 * Seçim kaydedilirken kutunun gösterdiği değer (15 ms'de bir, 6 sn): örnek "değer" ya da kutu kapalıyken (kayıt sürerken)
 * "değer*". Seçimden ÖNCE başlatılır, `ornekler` okur
 */
const ornekle = (sayfa: Sayfa, s: string) =>
  sayfa.evaluate((x) => {
    const w = window as unknown as { __kdvOrnek: string[] };
    w.__kdvOrnek = [];
    const t0 = Date.now();
    const zamanlayici = setInterval(() => {
      const el = document.querySelector(x) as HTMLSelectElement | null;
      w.__kdvOrnek.push(`${el?.value ?? "?"}${el?.disabled ? "*" : ""}`);
      if (Date.now() - t0 > 6_000) clearInterval(zamanlayici);
    }, 15);
  }, s);
const ornekler = (sayfa: Sayfa) => sayfa.evaluate(() => (window as unknown as { __kdvOrnek?: string[] }).__kdvOrnek ?? []);
/** Telefon ağı gibi: sayfanın POST istekleri (sunucu eylemleri) 800 ms gecikir; dönen işlev gecikmeyi kaldırır */
async function yavaslat(sayfa: Sayfa): Promise<() => Promise<void>> {
  await sayfa.route("**/*", async (r) => {
    if (r.request().method() === "POST") await new Promise((x) => setTimeout(x, 800));
    await r.continue();
  });
  return () => sayfa.unroute("**/*");
}
/** Örneklerde yeni değer bir kez göründükten sonra eski değere (kayıt sürerken ya da sonra) dönülmüş mü */
const eskiyeDondu = (o: string[], yeni: string, eski: string) => {
  const i = o.findIndex((x) => x.replaceAll("*", "") === yeni);
  return i >= 0 && o.slice(i).some((x) => x.replaceAll("*", "") === eski);
};
/** Ardışık aynı örnekler tek, kayıt sürerken eski değerde kalınan süreyle: "20 → 20* → 10; eski değer ~600 ms" */
const ozet = (o: string[], eski: string) => `${o.filter((x, i) => i === 0 || x !== o[i - 1]).join(" → ")}; eski değer ~${o.filter((x) => x === `${eski}*`).length * 15} ms`;
/** Seçim kutusunun seçili yazısı kutuya sığıyor mu: yazının genişliği (kutunun yazı tipiyle) ve kutunun iç genişliği */
const secimSigar = (sayfa: Sayfa, s: string) =>
  sayfa.evaluate((x) => {
    const el = document.querySelector(x) as HTMLSelectElement | null;
    if (!el) return { metin: "", gen: 0, ic: 0 };
    const st = getComputedStyle(el);
    const c = document.createElement("canvas").getContext("2d")!;
    c.font = `${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
    const metin = el.options[el.selectedIndex]?.text ?? "";
    return { metin, gen: Math.round(c.measureText(metin).width), ic: Math.round(el.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight)) };
  }, s);
const TURKCE = /[çğışöüÇĞİŞÖÜ]/g;
/** İngilizce bölgenin (lang=en) metni ve içindeki Türkçe harfler */
async function ingilizce(sayfa: Sayfa, ad: string): Promise<void> {
  const metin = await sayfa.evaluate(() => [...document.querySelectorAll("main [lang='en']")].map((x) => x.textContent ?? "").join(" "));
  const tr = metin.match(TURKCE);
  denetle(metin.length > 20 && !tr, `${ad}: İngilizce, Türkçe harf yok${tr ? ` (${tr.join("")})` : ""}`);
}

/** Türkiye'nin seçim kutusu: Ürünler'de ve Şube ayarları'nda aynı */
const TR_SECENEKLERI = [
  ["", "Seçilmedi"],
  ["20", "%20 genel oran (ev ve yaşam ürünlerinde genellikle bu)"],
  ["10", "%10 indirimli oran"],
  ["1", "%1 indirimli oran"],
  ["0", "%0 istisna"],
];
const OKC = "Yazarkasada (ÖKC) kullandığınız her KDV oranı için bir departman tanımlı olmalı (özellikle %1); bu, kasa tarafında kurulur.";
const KASA_NOTU_TR = "Kasada doğrudan açılan ürünler yine kasanın varsayılanıyla (%10) başlar; onların oranını kasada seçin.";
const KASA_FORMU_TR = "Kasanın ürün formunda %1 seçeneği yok: bu orandaki ürünleri panelde açın.";
const ALAN_UYARISI_TR = "Mağazanın KDV oranı seçilmedi: KDV oranı boş kalan ürün kasaya gitmez.";
const UYARI_TR = (n: number) => `KDV oranı seçilmedi: kendi oranı olmayan ${n} ürün kasaya gönderilmiyor. Ev ve yaşam ürünlerinde genellikle %20 genel oran kullanılır.`;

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
  // Sunucu eyleminin kimliği (yetki adımında doğrudan çağrı): derlemenin manifestinden
  let eylemKimligi: string | null = null;
  try {
    const m = JSON.parse(readFileSync(join(root, ".next/server/server-reference-manifest.json"), "utf8")) as { node: Record<string, { exportedName?: string; filename?: string }> };
    eylemKimligi = Object.entries(m.node).find(([, v]) => v.exportedName === "magazaKdvKaydet" && v.filename === "src/server/actions/magaza-urun.ts")?.[0] ?? null;
  } catch {
    console.error("Derleme yok (.next/server/server-reference-manifest.json): önce `npx next build`.");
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
  const { BRANCH_COOKIE } = await import("../src/lib/branches");
  const imzala = (k: Kisi) => session.signSession({ sub: String(k.id), name: k.name, role: k.role, sv: k.sv });

  const sql = postgres(DB_URL, { max: 2, onnotice: () => {} });
  const env = { ...yalnizBuAdres(DB_URL), AUTH_SECRET, ADMIN_2FA_OPTIONAL: "1" };
  let sunucu: ChildProcess | null = null;
  const tarayici = await pw.chromium.launch();
  const baglamlar: Baglam[] = [];

  /** Kişinin oturumu (ve `sube` verilirse şube çerezi) yeni bağlamda */
  const oturumlu = async (k: Kisi, o: Record<string, unknown>, sube?: string): Promise<{ baglam: Baglam; sayfa: Sayfa }> => {
    const baglam = await tarayici.newContext(o);
    baglamlar.push(baglam);
    const guvenli = session.SESSION_COOKIE.startsWith("__Host-");
    await baglam.addCookies([
      { name: session.SESSION_COOKIE, value: await imzala(k), url: guvenli ? BASE.replace(/^http:/, "https:") : BASE, httpOnly: true, secure: guvenli, sameSite: "Lax" },
      ...(sube ? [{ name: BRANCH_COOKIE, value: sube, url: BASE, sameSite: "Lax" }] : []),
    ]);
    const sayfa = await baglam.newPage();
    sayfa.on("pageerror", (e) => denetle(false, `sayfa hatası (${k.name}): ${e.message}`));
    return { baglam, sayfa };
  };
  const kapat = async (b: { baglam: Baglam }) => {
    await b.baglam.close().catch(() => {});
    const i = baglamlar.indexOf(b.baglam);
    if (i >= 0) baglamlar.splice(i, 1);
  };
  /** Mağazanın Ürünler ekranı: içerik (başlık) gelene dek */
  const urunlerAc = async (sayfa: Sayfa, ek = "") => {
    await sayfa.goto(`${BASE}${LISTE}${ek}`, { waitUntil: "networkidle" });
    await sayfa.waitForFunction(() => !!document.querySelector("main h1") && !document.querySelector("main")?.textContent?.includes("Yükleniyor…"), undefined, { timeout: 30_000 }).catch(() => {});
  };
  /** Ürünler kutusundan seçer; kutu yeni değerle çizilip bildirim gelene dek bekler */
  const kutudanSec = async (sayfa: Sayfa, kod: string, bildirim: string): Promise<boolean> => {
    await sayfa.selectOption("[data-magaza-kdv-secim]", kod);
    return olduMu(
      sayfa,
      (a) => {
        const [k, b] = a as [string, string];
        const kutu = document.querySelector("[data-magaza-kdv]");
        const s = document.querySelector("[data-magaza-kdv-secim]") as HTMLSelectElement | null;
        return kutu?.getAttribute("data-magaza-kdv") === k && s?.value === k && !s.disabled && document.querySelector("[data-magaza-kdv-kaydedildi]")?.textContent?.trim() === b;
      },
      [kod, bildirim],
    );
  };
  const kutuMetni = (sayfa: Sayfa) => metinOf(sayfa, "[data-magaza-kdv]");

  // Veritabanı okumaları
  const ayarOku = async (sube: string) => (await sql<{ value: { varsayilan?: string | null } }[]>`SELECT value FROM branch_settings WHERE branch_id = ${sube} AND grp = ${AYAR}`)[0]?.value?.varsayilan ?? null;
  const menuIsareti = async (sube: string) => Number((await sql<{ value: { n?: number } }[]>`SELECT value FROM integration_state WHERE key = ${`pos_menu:${sube}`}`)[0]?.value?.n ?? 0);
  const menuHam = async (sube: string) => JSON.stringify((await sql<{ value: unknown }[]>`SELECT value FROM integration_state WHERE key = ${`pos_menu:${sube}`}`)[0]?.value ?? null);
  const gunluk = async (sube: string) =>
    sql<{ user_id: number | null; detail: string }[]>`SELECT user_id, detail FROM activity_log WHERE branch_id = ${sube} AND action = 'Şube ayarı' ORDER BY id`;
  const vergiKoduOku = async (id: number) => (await sql<{ vergi_kodu: string | null }[]>`SELECT vergi_kodu FROM perakende_urunler WHERE id = ${id}`)[0]?.vergi_kodu ?? null;

  try {
    console.log("Veri: iki mağaza (Türk lirası, KES), beş kişi, sekiz ürün");
    const { k, u } = await hazirla(sql);
    const tuzlaMenuOnce = await menuHam("tuzla");
    const menuOnce = await menuIsareti(TRY);
    denetle(eylemKimligi, `sunucu eyleminin kimliği derlemede (magazaKdvKaydet: ${eylemKimligi ? "var" : "yok"})`);

    sunucu = sunucuyuAc(env);
    await bekle(async () => (await fetch(`${BASE}/giris`, { redirect: "manual" })).status < 500, 90_000, "sunucu açılmadı");
    console.log(`Sunucu ${BASE}, Chromium ${tarayici.version()}`);

    // ── 1. Türk lirası mağaza: kutu ──────────────────────────────────────────────────────────────────────────────
    console.log("1a. TRY mağaza · yönetici · 1280 px · oran seçilmemiş");
    const y = await oturumlu(k.yonetici, BILGISAYAR, TRY);
    await urunlerAc(y.sayfa);
    denetle(await varMi(y.sayfa, "main [data-magaza-kdv]"), "Ürünler'de \"Mağazanın KDV'si\" kutusu");
    // Sayfanın içinde adlı işlev yok: tsx'in `__name` sarmalayıcısı tarayıcıda tanımsız
    const sira = await y.sayfa.evaluate(() => {
      const h1 = document.querySelector("main h1");
      const kutu = document.querySelector("[data-magaza-kdv]");
      const liste = document.querySelector("[data-toplu-cubugu]");
      if (!h1 || !kutu || !liste) return false;
      return Boolean(h1.compareDocumentPosition(kutu) & Node.DOCUMENT_POSITION_FOLLOWING) && Boolean(kutu.compareDocumentPosition(liste) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    denetle(sira, "kutu Ürünler'in başında: başlıktan sonra, listeden önce");
    denetle((await metinOf(y.sayfa, "#magaza-kdv-baslik")) === "Mağazanın KDV'si", `kutunun başlığı ("${await metinOf(y.sayfa, "#magaza-kdv-baslik")}")`);
    denetle((await ozellik(y.sayfa, "[data-magaza-kdv]", "data-magaza-kdv")) === "" && (await degerOf(y.sayfa, "[data-magaza-kdv-secim]")) === "", "oran seçilmemiş (kutu boş)");
    const trSec = await secenekler(y.sayfa, "[data-magaza-kdv-secim]");
    denetle(JSON.stringify(trSec) === JSON.stringify(TR_SECENEKLERI), `seçenekler ülkenin tablosu, önerilen %20 ilk (${JSON.stringify(trSec)})`);
    denetle((await ozellik(y.sayfa, "[data-kdv-secilmedi]", "data-kdv-secilmedi")) === "4", `uyarı kasaya gitmeyen ürünleri sayar: 4 (arşivdeki ve kendi oranı olan sayılmaz; ${await ozellik(y.sayfa, "[data-kdv-secilmedi]", "data-kdv-secilmedi")})`);
    denetle((await metinOf(y.sayfa, "[data-kdv-secilmedi]")) === UYARI_TR(4), `uyarının metni %20 önerisiyle ("${await metinOf(y.sayfa, "[data-kdv-secilmedi]")}")`);
    let kutu = await kutuMetni(y.sayfa);
    denetle(kutu.includes(OKC), "ÖKC (yazarkasa) bölüm notu");
    denetle(!kutu.includes("Kasada doğrudan açılan"), "oran yokken kasa notu yok");
    await duzen(y.sayfa, "Ürünler (oran yok) 1280 px", ["[data-magaza-kdv-secim]"], false);
    await ekran(y.sayfa, "tr-urunler-oransiz-1280");

    console.log("1b. Ürün formu · oran seçilmemiş");
    await y.sayfa.goto(`${BASE}${LISTE}/yeni`, { waitUntil: "networkidle" });
    await y.sayfa.waitForSelector("[data-urun-formu='yeni']", { timeout: 30_000 });
    const form = await y.sayfa.evaluate(() => {
      const s = document.querySelector("[data-urun-formu] [data-alan='vergiKodu']") as HTMLSelectElement | null;
      const izgara = s?.closest(".grid");
      return {
        var: !!s,
        etiket: s ? (document.querySelector(`label[for='${s.id}']`)?.textContent?.trim() ?? "") : "",
        ipucu: s?.closest("div.flex-col")?.textContent ?? "",
        uyari: document.querySelector("[data-urun-formu] [data-kdv-alan-secilmedi]")?.textContent?.trim() ?? "",
        fiyatYaninda: !!izgara?.querySelector("[data-alan='fiyat']"),
        kraIcinde: !!s?.closest("details[data-kra]"),
        ilk: s?.options[0]?.textContent?.trim() ?? "",
        degerler: [...(s?.options ?? [])].map((o) => o.value),
      };
    });
    denetle(form.var && form.etiket === "KDV oranı", `formda "KDV oranı" alanı ("${form.etiket}")`);
    denetle(form.fiyatYaninda && !form.kraIcinde, "KDV oranı fiyatlarla aynı ızgarada, KRA bölümünde değil");
    denetle(form.uyari === ALAN_UYARISI_TR, `oran yokken alanın altında uyarı "${ALAN_UYARISI_TR}" ("${form.uyari}")`);
    denetle(!/mağazanın oranı geçer/.test(form.ipucu), `oran yokken ipucu "mağazanın oranı geçer" demez ("${form.ipucu}")`);
    denetle(form.ilk === "Mağaza oranı (seçilmedi)", `oran yokken boş seçenek "Mağaza oranı (seçilmedi)" ("${form.ilk}")`);
    denetle(JSON.stringify(form.degerler) === JSON.stringify(["", "20", "10", "1", "0"]), `formun seçenekleri ülkenin tablosu (${JSON.stringify(form.degerler)})`);

    console.log("1c. Düzen · oran seçilmemiş · 320 ve 768 px (yönetici, dokunmatik)");
    for (const w of [320, 768] as const) {
      const t = await oturumlu(k.yonetici, TELEFON(w, w === 320 ? 640 : 1024), TRY);
      await urunlerAc(t.sayfa);
      await duzen(t.sayfa, `Ürünler kutusu (oran yok) ${w} px`, ["[data-magaza-kdv-secim]"]);
      await ekran(t.sayfa, `tr-urunler-oransiz-${w}`);
      await t.sayfa.goto(`${BASE}${LISTE}/yeni`, { waitUntil: "networkidle" });
      await t.sayfa.waitForSelector("[data-urun-formu='yeni']", { timeout: 30_000 });
      await duzen(t.sayfa, `Yeni ürün formu (Türkiye) ${w} px`, ["[data-urun-formu] [data-alan='vergiKodu']"]);
      // Oran yokken "ürün kasaya gitmez" telefonda ve tablette de okunmalı: alanın altındaki uyarı ekranın içinde ve
      // kesilmeden (seçeneğin kısa yazısı dar kutuda kesilse de bilgi uyarıdadır)
      const uy = await t.sayfa.evaluate(() => {
        const e = document.querySelector("[data-urun-formu] [data-kdv-alan-secilmedi]") as HTMLElement | null;
        const p = e?.closest("p");
        const k = p?.getBoundingClientRect();
        return {
          metin: e?.textContent?.trim() ?? "",
          gorunur: !!k && k.width > 0 && k.height > 0,
          icinde: !!k && k.left >= -0.5 && k.right <= document.documentElement.clientWidth + 0.5,
          // Uyarının yazı kutusu (satırları saran esnek öğe) ve kutunun kendisi yatayda taşmaz
          kesilmedi: !!e?.parentElement && !!p && e.parentElement.scrollWidth <= e.parentElement.clientWidth + 0.5 && p.scrollWidth <= p.clientWidth + 0.5,
        };
      });
      denetle(
        uy.metin === ALAN_UYARISI_TR && uy.gorunur && uy.icinde && uy.kesilmedi,
        `Yeni ürün formu ${w} px: oran yokken "ürün kasaya gitmez" uyarısı ekranın içinde ve kesilmeden okunur (${JSON.stringify(uy)})`,
      );
      const sig = await secimSigar(t.sayfa, "[data-urun-formu] [data-alan='vergiKodu']");
      // PN16: boş seçeneğin yazısı kutunun yazı alanına sığar (önceden 320 px'te 3 px taşıyordu)
      denetle(sig.metin === "Mağaza oranı (seçilmedi)" && sig.gen <= sig.ic, `Yeni ürün formu ${w} px: boş seçeneğin yazısı kutuya sığar ("${sig.metin}" ${sig.gen} px, kutu ${sig.ic} px)`);
      await ekran(t.sayfa, `tr-urun-formu-${w}`);
      await kapat(t);
    }

    console.log("1d. %20 seçilir · %10 · %1 · yenileme · seçimi kaldırma · %20");
    await urunlerAc(y.sayfa);
    denetle(await kutudanSec(y.sayfa, "20", "Mağazanın KDV'si: %20 genel oran"), "%20 seçildi: hemen kaydedildi, bildirim \"Mağazanın KDV'si: %20 genel oran\"");
    denetle(!(await varMi(y.sayfa, "[data-kdv-secilmedi]")), "%20'de uyarı kalktı");
    kutu = await kutuMetni(y.sayfa);
    denetle(kutu.includes(KASA_NOTU_TR) && !kutu.includes(KASA_FORMU_TR), `%20'de kasa notu (kasanın kendi formu %10'la başlar) ("${kutu.slice(0, 260)}")`);
    denetle((await ayarOku(TRY)) === "20", `veritabanında magaza.kdv = 20 (${await ayarOku(TRY)})`);
    // Kayıt sürerken (telefon ağı gibi 800 ms gecikmeyle) kutu seçilen oranı gösterir: eskisine dönüp sonra yeniye atlamaz
    const hizlandir1 = await yavaslat(y.sayfa);
    await ornekle(y.sayfa, "[data-magaza-kdv-secim]");
    denetle(await kutudanSec(y.sayfa, "10", "Mağazanın KDV'si: %10 indirimli oran"), "%10 seçildi");
    await hizlandir1();
    const o1 = await ornekler(y.sayfa);
    denetle(o1.includes("10*") && !eskiyeDondu(o1, "10", "20"), `Ürünler: kayıt sürerken kutu seçilen %10'u gösterir, eski %20'ye dönmez (kutunun gösterdiği: ${ozet(o1, "20")})`);
    kutu = await kutuMetni(y.sayfa);
    denetle(!kutu.includes("Kasada doğrudan açılan"), "%10'da (kasanın varsayılanı) kasa notu yok");
    denetle(kutu.includes(OKC), "ÖKC notu yerinde");
    denetle(await kutudanSec(y.sayfa, "1", "Mağazanın KDV'si: %1 indirimli oran"), "%1 seçildi");
    kutu = await kutuMetni(y.sayfa);
    denetle(kutu.includes(KASA_NOTU_TR) && kutu.includes(KASA_FORMU_TR), `%1'de "Kasanın ürün formunda %1 seçeneği yok" notu ("${kutu.slice(0, 320)}")`);
    await y.sayfa.reload({ waitUntil: "networkidle" });
    await y.sayfa.waitForSelector("[data-magaza-kdv]", { timeout: 30_000 });
    denetle(
      (await ozellik(y.sayfa, "[data-magaza-kdv]", "data-magaza-kdv")) === "1" && (await degerOf(y.sayfa, "[data-magaza-kdv-secim]")) === "1" && (await kutuMetni(y.sayfa)).includes(KASA_FORMU_TR),
      "sayfa yenilenince %1 seçili, not yerinde (kalıcı)",
    );
    // %1'li en uzun notla telefonda düzen
    {
      const t = await oturumlu(k.yonetici, TELEFON(320, 640), TRY);
      await urunlerAc(t.sayfa);
      await duzen(t.sayfa, "Ürünler kutusu (%1, kasa notlarıyla) 320 px", ["[data-magaza-kdv-secim]"]);
      await ekran(t.sayfa, "tr-urunler-yuzde1-320");
      await kapat(t);
    }
    denetle(await kutudanSec(y.sayfa, "", "Mağazanın KDV seçimi kaldırıldı"), "seçim kaldırıldı: bildirim \"Mağazanın KDV seçimi kaldırıldı\"");
    denetle((await ozellik(y.sayfa, "[data-kdv-secilmedi]", "data-kdv-secilmedi")) === "4" && !(await kutuMetni(y.sayfa)).includes("Kasada doğrudan açılan"), "seçim kalkınca uyarı 4 ürünle geri geldi, kasa notu yok");
    denetle((await ayarOku(TRY)) === null, `veritabanında seçim boş (${await ayarOku(TRY)})`);
    denetle(await kutudanSec(y.sayfa, "20", "Mağazanın KDV'si: %20 genel oran"), "yeniden %20");
    const g1 = await gunluk(TRY);
    const beklenen1 = [
      "seçilmedi → %20 genel oran",
      "%20 genel oran → %10 indirimli oran",
      "%10 indirimli oran → %1 indirimli oran",
      "%1 indirimli oran → seçilmedi",
      "seçilmedi → %20 genel oran",
    ].map((x) => `${TRY_ADI} · Mağazanın KDV'si: ${x}`);
    denetle(
      JSON.stringify(g1.map((r) => r.detail)) === JSON.stringify(beklenen1) && g1.every((r) => r.user_id === k.yonetici.id),
      `işlem geçmişinde beş "Şube ayarı" satırı, yöneticinin adıyla (${JSON.stringify(g1.map((r) => r.detail))})`,
    );
    denetle((await menuIsareti(TRY)) === menuOnce + 5, `mağazanın menü işareti her seçimde bir arttı (${menuOnce} → ${await menuIsareti(TRY)})`);
    await ekran(y.sayfa, "tr-urunler-yuzde20-1280");

    // ── 2. Ürün formu: kendi %10'u ─────────────────────────────────────────────────────────────────────────────
    console.log("2. Ürün formu · ürüne kendi %10'u");
    await y.sayfa.goto(`${BASE}${LISTE}/yeni`, { waitUntil: "networkidle" });
    await y.sayfa.waitForSelector("[data-urun-formu='yeni']", { timeout: 30_000 });
    const ilk20 = await y.sayfa.evaluate(() => (document.querySelector("[data-urun-formu] [data-alan='vergiKodu']") as HTMLSelectElement | null)?.options[0]?.textContent?.trim() ?? "");
    denetle(ilk20 === "Mağaza oranı (%20)", `%20 seçiliyken boş seçenek "Mağaza oranı (%20)" ("${ilk20}")`);
    const ipucu20 = await y.sayfa.evaluate(() => (document.querySelector("[data-urun-formu] [data-alan='vergiKodu']") as HTMLElement | null)?.closest("div.flex-col")?.textContent ?? "");
    denetle(
      ipucu20.includes("Boş bırakırsanız mağazanın oranı geçer") && !(await varMi(y.sayfa, "[data-urun-formu] [data-kdv-alan-secilmedi]")),
      `%20 seçiliyken ipucu "Boş bırakırsanız mağazanın oranı geçer", uyarı yok ("${ipucu20}")`,
    );
    const ortuBarkod = barkodOf("869", 77);
    await y.sayfa.fill("[data-alan='ad']", "Masa Örtüsü");
    await y.sayfa.fill("[data-alan='barkod']", ortuBarkod);
    await y.sayfa.fill("[data-alan='fiyat']", "450");
    await y.sayfa.selectOption("[data-urun-formu] [data-alan='vergiKodu']", "10");
    await y.sayfa.click("[data-urun-kaydet]");
    await y.sayfa.waitForURL(/\/urunler\/\d+$/, { timeout: 20_000 }).catch(() => {});
    const ortu = Number(/\/urunler\/(\d+)$/.exec(y.sayfa.url())?.[1] ?? 0);
    denetle(ortu > 0, `ürün kaydedildi (${y.sayfa.url().replace(BASE, "")})`);
    if (ortu > 0) {
      denetle((await vergiKoduOku(ortu)) === "10", `veritabanında vergi_kodu 10 (${await vergiKoduOku(ortu)})`);
      await y.sayfa.waitForSelector("[data-urun-formu='duzenle']", { timeout: 20_000 }).catch(() => {});
      denetle((await degerOf(y.sayfa, "[data-urun-formu] [data-alan='vergiKodu']")) === "10", "ürünün sayfasında KDV oranı %10 seçili");
      await urunlerAc(y.sayfa, "?q=Masa");
      const satir = await metinOf(y.sayfa, `[data-urun-satiri='${ortu}']`);
      denetle(/KDV %10/.test(satir), `listede "KDV %10" ("${satir.slice(0, 140)}")`);
    }
    await urunlerAc(y.sayfa);
    const kitapSatiri = await metinOf(y.sayfa, `[data-urun-satiri='${u.kitap}']`);
    denetle(/KDV %0/.test(kitapSatiri), `kendi %0'ı olan ürün listede "KDV %0" ("${kitapSatiri.slice(0, 140)}")`);
    denetle(!/KDV/.test(await metinOf(y.sayfa, `[data-urun-satiri='${u.nevresim}']`)), "kendi oranı olmayan ürünün satırında KDV etiketi yok (mağazanınki geçer)");
    // Ürün bul (müdür): kartta "KDV %10"
    const mb = await oturumlu(k.tryMudur, BILGISAYAR);
    await mb.sayfa.goto(`${BASE}${BUL}`, { waitUntil: "networkidle" });
    await mb.sayfa.waitForSelector("#urun-bul-kutu", { timeout: 30_000 });
    await mb.sayfa.click("#urun-bul-kutu");
    await mb.sayfa.keyboard.type(ortuBarkod, { delay: 5 });
    await mb.sayfa.keyboard.press("Enter");
    await mb.sayfa.waitForSelector(`[data-urun-karti='${ortu}']`, { timeout: 15_000 }).catch(() => {});
    const kart = await metinOf(mb.sayfa, `[data-urun-karti='${ortu}']`);
    denetle(/KDV %10/.test(kart), `Ürün bul'un kartında "KDV %10" ("${kart.slice(0, 120)}")`);
    denetle(!(await varMi(mb.sayfa, "[data-magaza-kdv]")), "Ürün bul'da kutu yok (yalnız Ürünler'de)");
    await ekran(mb.sayfa, "tr-urun-bul-kdv10-1280");
    await kapat(mb);

    // ── 3. Toplu işlem ───────────────────────────────────────────────────────────────────────────────────────────
    console.log("3. Toplu işlem · seçili iki ürüne %1, sonra temizleme");
    await urunlerAc(y.sayfa);
    const topluAc = async (s: Sayfa) => {
      await s.click(`[data-sec='${u.nevresim}']`);
      await s.click(`[data-sec='${u.havlu}']`);
      await s.click("[data-toplu-ac='secim']");
      await s.waitForSelector("dialog[open] [data-toplu-islem]", { timeout: 15_000 });
      await s.selectOption("[data-toplu-tur]", "vergi");
      await s.waitForSelector("dialog[open] select[data-toplu-deger]", { timeout: 10_000 });
    };
    await topluAc(y.sayfa);
    const turler = await secenekler(y.sayfa, "[data-toplu-tur]");
    denetle(turler.some(([d, ad]) => d === "vergi" && ad === "KDV oranı ata"), `toplu işlemin türü "KDV oranı ata" (${JSON.stringify(turler.find(([d]) => d === "vergi"))})`);
    const topluSec = await secenekler(y.sayfa, "[data-toplu-deger]");
    denetle(
      JSON.stringify(topluSec) === JSON.stringify([["", "Mağaza oranı (%20)"], ["20", "%20 genel oran"], ["10", "%10 indirimli oran"], ["1", "%1 indirimli oran"], ["0", "%0 istisna"]]),
      `toplu işlemin seçenekleri, boşu mağazanın oranı (${JSON.stringify(topluSec)})`,
    );
    denetle((await metinOf(y.sayfa, "dialog[open] [data-toplu-islem]")).includes("%20, %10, %1, %0; boş bırakılırsa mağazanın oranı"), "ipucu \"%20, %10, %1, %0; boş bırakılırsa mağazanın oranı\"");
    // Türkiye'de vergi kodu KDV oranıdır (formdaki alanın adı "KDV oranı"): değer alanının etiketi de öyle
    const topluEtiket = await metinOf(y.sayfa, "dialog[open] label[for='toplu-deger']");
    denetle(topluEtiket === "KDV oranı", `toplu işlemde değer alanının etiketi "KDV oranı" (formdaki gibi; ekrandaki: "${topluEtiket}")`);
    denetle(!(await varMi(y.sayfa, "dialog[open] [data-kdv-alan-secilmedi]")), "mağaza %20 seçmişken toplu işlemde \"kasaya gitmez\" uyarısı yok");
    await y.sayfa.selectOption("[data-toplu-deger]", "1");
    await y.sayfa.click("[data-toplu-onizle]");
    await y.sayfa.waitForSelector("[data-toplu-onizleme]", { timeout: 15_000 }).catch(() => {});
    denetle((await ozellik(y.sayfa, "[data-toplu-onizleme]", "data-toplu-onizleme")) === "2", "önizleme: iki ürün değişecek");
    const onz1 = await y.sayfa.evaluate(() => [...document.querySelectorAll("[data-onizleme-satiri]")].map((x) => x.textContent?.replace(/\s+/g, " ").trim() ?? ""));
    denetle(onz1.length === 2 && onz1.every((x) => x.endsWith("(%20) → %1")), `önizlemede eski → yeni "(%20) → %1" (${JSON.stringify(onz1)})`);
    await duzen(y.sayfa, "Toplu işlem penceresi (KDV) 1280 px", ["dialog[open] [data-toplu-tur]", "dialog[open] [data-toplu-deger]"], false);
    await ekran(y.sayfa, "tr-toplu-kdv-onizleme-1280");
    await y.sayfa.click("[data-toplu-uygula]");
    await y.sayfa.waitForSelector("[data-toplu-sonuc]", { timeout: 20_000 }).catch(() => {});
    denetle((await ozellik(y.sayfa, "[data-toplu-sonuc]", "data-toplu-sonuc")) === "2", "uygulandı: iki ürün");
    denetle((await vergiKoduOku(u.nevresim)) === "1" && (await vergiKoduOku(u.havlu)) === "1", `veritabanında iki ürünün vergi_kodu 1 (${await vergiKoduOku(u.nevresim)}, ${await vergiKoduOku(u.havlu)})`);
    denetle((await vergiKoduOku(u.perde)) === null, "seçilmeyen ürün değişmedi");
    await y.sayfa.keyboard.press("Escape");
    await olduMu(y.sayfa, () => !document.querySelector("dialog[open]"), null, 10_000);
    await olduMu(y.sayfa, (id) => /KDV %1(?!\d)/.test(document.querySelector(`[data-urun-satiri='${id}']`)?.textContent ?? ""), u.nevresim, 15_000);
    denetle(/KDV %1(?!\d)/.test(await metinOf(y.sayfa, `[data-urun-satiri='${u.nevresim}']`)), "listede \"KDV %1\"");
    // Temizleme: boş değer (mağazanın oranı)
    await urunlerAc(y.sayfa);
    await topluAc(y.sayfa);
    denetle((await degerOf(y.sayfa, "[data-toplu-deger]")) === "", "değer boş: mağazanın oranı");
    await y.sayfa.click("[data-toplu-onizle]");
    await y.sayfa.waitForSelector("[data-toplu-onizleme]", { timeout: 15_000 }).catch(() => {});
    const onz2 = await y.sayfa.evaluate(() => [...document.querySelectorAll("[data-onizleme-satiri]")].map((x) => x.textContent?.replace(/\s+/g, " ").trim() ?? ""));
    denetle(onz2.length === 2 && onz2.every((x) => x.endsWith("%1 → (%20)")), `temizleme önizlemesi "%1 → (%20)" (${JSON.stringify(onz2)})`);
    await y.sayfa.click("[data-toplu-uygula]");
    await y.sayfa.waitForSelector("[data-toplu-sonuc]", { timeout: 20_000 }).catch(() => {});
    denetle((await vergiKoduOku(u.nevresim)) === null && (await vergiKoduOku(u.havlu)) === null, `temizlendi: veritabanında vergi_kodu boş (${await vergiKoduOku(u.nevresim)}, ${await vergiKoduOku(u.havlu)})`);
    await y.sayfa.keyboard.press("Escape");
    // Telefonda (320 px, müdür) pencere: önizlemeye dek, uygulanmaz
    {
      const t = await oturumlu(k.tryMudur, TELEFON(320, 640));
      await urunlerAc(t.sayfa);
      await topluAc(t.sayfa);
      await t.sayfa.selectOption("[data-toplu-deger]", "0");
      await t.sayfa.click("[data-toplu-onizle]");
      await t.sayfa.waitForSelector("[data-toplu-onizleme]", { timeout: 15_000 }).catch(() => {});
      await duzen(t.sayfa, "Toplu işlem penceresi (KDV, önizleme) 320 px", ["dialog[open] [data-toplu-tur]", "dialog[open] [data-toplu-deger]"]);
      await ekran(t.sayfa, "tr-toplu-kdv-onizleme-320");
      await kapat(t);
    }
    denetle((await vergiKoduOku(u.nevresim)) === null, "telefondaki önizleme uygulanmadı");

    // ── 4. Şube ayarları ─────────────────────────────────────────────────────────────────────────────────────────
    console.log("4. Şube ayarları · yönetici");
    const ayarAc = async (s: Sayfa, sube: string) => {
      await s.goto(`${BASE}/panel/subeler/${sube}`, { waitUntil: "networkidle" });
      await s.waitForFunction(() => !!document.querySelector("main h1") && !/Yükleniyor…/.test(document.querySelector("main")?.textContent ?? ""), undefined, { timeout: 30_000 }).catch(() => {});
    };
    await ayarAc(y.sayfa, TRY);
    denetle(await varMi(y.sayfa, "#magaza-kdv"), "mağazanın Şube ayarları'nda \"Mağazanın KDV'si\" kartı");
    denetle((await metinOf(y.sayfa, "#magaza-kdv")).startsWith("Mağazanın KDV'si"), "kartın başlığı \"Mağazanın KDV'si\"");
    const etiket = await y.sayfa.evaluate(() => (document.querySelector("label[for='magaza-kdv-ayar']") as HTMLElement | null)?.innerText?.trim() ?? "");
    denetle(etiket === `${TRY_ADI}: varsayılan KDV oranı`, `alanın etiketi ekranda "${TRY_ADI}: varsayılan KDV oranı" (KDV büyük harf; "${etiket}")`);
    denetle((await degerOf(y.sayfa, "#magaza-kdv-ayar")) === "20", "kayıtlı değer (%20) seçili");
    const ayarSec = await secenekler(y.sayfa, "#magaza-kdv-ayar");
    denetle(JSON.stringify(ayarSec) === JSON.stringify(TR_SECENEKLERI), `kartın seçenekleri Ürünler'inkiyle aynı (${JSON.stringify(ayarSec)})`);
    let kart4 = await metinOf(y.sayfa, "#magaza-kdv");
    denetle(kart4.includes(KASA_NOTU_TR) && kart4.includes(OKC), "kartta kasa notu ve ÖKC notu (%20)");
    await duzen(y.sayfa, "Şube ayarları (mağaza) 1280 px", ["#magaza-kdv-ayar"], false);
    await ekran(y.sayfa, "tr-sube-ayarlari-1280");
    const g4once = (await gunluk(TRY)).length;
    const hizlandir4 = await yavaslat(y.sayfa);
    await ornekle(y.sayfa, "#magaza-kdv-ayar");
    await y.sayfa.selectOption("#magaza-kdv-ayar", "10");
    const bildirim4 = `${TRY_ADI}: Mağazanın KDV'si: %10 indirimli oran`;
    denetle(await olduMu(y.sayfa, (b) => [...document.querySelectorAll("[data-sonner-toast]")].some((t) => t.textContent?.includes(b as string)), bildirim4), `bildirim "${bildirim4}"`);
    await bekle(async () => (await ayarOku(TRY)) === "10", 10_000, "Şube ayarları'ndan %10").catch(() => {});
    denetle((await ayarOku(TRY)) === "10", `veritabanında 10 (${await ayarOku(TRY)})`);
    const g4 = await gunluk(TRY);
    denetle(g4.length === g4once + 1 && g4.at(-1)?.detail === `${TRY_ADI} · Mağazanın KDV'si: %20 genel oran → %10 indirimli oran`, `işlem geçmişine satır (${g4.at(-1)?.detail})`);
    // Sayfa yeni değerle kalır (eylem sayfayı yeniden doğrular): seçim geri dönmez, %10'da kasa notu kalkar
    await new Promise((r) => setTimeout(r, 1_500));
    await hizlandir4();
    const o4 = await ornekler(y.sayfa);
    denetle(o4.includes("10*") && !eskiyeDondu(o4, "10", "20"), `Şube ayarları: kayıt sürerken seçim %10'u gösterir, eski %20'ye dönmez (seçimin gösterdiği: ${ozet(o4, "20")})`);
    const kalan = await olduMu(y.sayfa, () => (document.querySelector("#magaza-kdv-ayar") as HTMLSelectElement | null)?.value === "10" && !(document.querySelector("#magaza-kdv-ayar") as HTMLSelectElement).disabled, null, 10_000);
    denetle(kalan, `kaydedince seçim %10'da kalır (ekrandaki: ${await degerOf(y.sayfa, "#magaza-kdv-ayar")})`);
    kart4 = await metinOf(y.sayfa, "#magaza-kdv");
    denetle(!kart4.includes("Kasada doğrudan açılan"), `kaydedince kart güncel: %10'da kasa notu yok ("${kart4.slice(0, 200)}")`);
    await y.sayfa.reload({ waitUntil: "networkidle" });
    await y.sayfa.waitForSelector("#magaza-kdv-ayar", { timeout: 30_000 }).catch(() => {});
    denetle((await degerOf(y.sayfa, "#magaza-kdv-ayar")) === "10" && !(await metinOf(y.sayfa, "#magaza-kdv")).includes("Kasada doğrudan açılan"), "yenilenince %10 seçili, kasa notu yok");
    await y.sayfa.selectOption("#magaza-kdv-ayar", "20");
    await bekle(async () => (await ayarOku(TRY)) === "20", 10_000, "Şube ayarları'ndan %20").catch(() => {});
    denetle((await ayarOku(TRY)) === "20", "Şube ayarları'ndan yeniden %20");
    await urunlerAc(y.sayfa);
    denetle((await ozellik(y.sayfa, "[data-magaza-kdv]", "data-magaza-kdv")) === "20", "Ürünler'deki kutu Şube ayarları'ndaki seçimi gösterir (%20)");
    // Kenya mağazasının kartı (sayfa Türkçe)
    await ayarAc(y.sayfa, KES);
    const keAyar = await secenekler(y.sayfa, "#magaza-kdv-ayar");
    denetle(
      JSON.stringify(keAyar) === JSON.stringify([["", "Seçilmedi: kasanın varsayılanı (B)"], ["B", "B · %16 genel oran"], ["C", "C · %0 sıfır oranlı"], ["A", "A · muaf"]]),
      `Kenya mağazasının kartı: kasanın varsayılanı (B) ve B/C/A (${JSON.stringify(keAyar)})`,
    );
    const keKart = await metinOf(y.sayfa, "#magaza-kdv");
    denetle(!keKart.includes("ÖKC") && !/KDV oranı seçilmedi/.test(keKart), "Kenya kartında ÖKC notu ve uyarı yok");
    // Kafe Tuzla
    await ayarAc(y.sayfa, "tuzla");
    const tuzlaAyar = await metinOf(y.sayfa, "main");
    denetle(/Şube ayarları/.test(tuzlaAyar) && tuzlaAyar.length > 200, "Tuzla'nın Şube ayarları açıldı");
    denetle(!(await varMi(y.sayfa, "#magaza-kdv")) && !tuzlaAyar.includes("Mağazanın KDV'si"), "kafe Tuzla'nın Şube ayarları'nda KDV kartı yok");
    // Telefonda ve tablette kart
    for (const w of [320, 768] as const) {
      const t = await oturumlu(k.yonetici, TELEFON(w, w === 320 ? 640 : 1024));
      await ayarAc(t.sayfa, TRY);
      await t.sayfa.waitForSelector("#magaza-kdv-ayar", { timeout: 30_000 }).catch(() => {});
      await duzen(t.sayfa, `Şube ayarları kartı ${w} px`, ["#magaza-kdv-ayar"]);
      await ekran(t.sayfa, `tr-sube-ayarlari-${w}`);
      await kapat(t);
    }

    // ── 5. Kenya mağazası (İngilizce) ────────────────────────────────────────────────────────────────────────────
    console.log("5. KES mağaza · müdür · 320 px (İngilizce)");
    const kp = await oturumlu(k.kesMudur, TELEFON(320, 640, "en-GB"));
    await urunlerAc(kp.sayfa);
    denetle(await varMi(kp.sayfa, "main [lang='en'] [data-magaza-kdv]"), "kutu İngilizce bölgede (lang=en)");
    denetle((await metinOf(kp.sayfa, "#magaza-kdv-baslik")) === "Store VAT", `başlık "Store VAT" ("${await metinOf(kp.sayfa, "#magaza-kdv-baslik")}")`);
    const keSec = await secenekler(kp.sayfa, "[data-magaza-kdv-secim]");
    denetle(
      JSON.stringify(keSec) === JSON.stringify([["", "Not chosen: the till default (B)"], ["B", "B · 16% standard rate"], ["C", "C · 0% zero-rated"], ["A", "A · exempt"]]),
      `seçenekler B/C/A, boşu kasanın varsayılanı (${JSON.stringify(keSec)})`,
    );
    let keKutu = await kutuMetni(kp.sayfa);
    denetle(!(await varMi(kp.sayfa, "[data-kdv-secilmedi]")) && !/fiscal till/i.test(keKutu) && !/created directly on the till/.test(keKutu), "Kenya'da uyarı, ÖKC notu ve (seçim yokken) kasa notu yok");
    await duzen(kp.sayfa, "Ürünler kutusu (Kenya) 320 px", ["[data-magaza-kdv-secim]"]);
    denetle(await kutudanSec(kp.sayfa, "C", "Store VAT: C · 0% zero-rated"), "C seçildi: bildirim \"Store VAT: C · 0% zero-rated\"");
    keKutu = await kutuMetni(kp.sayfa);
    denetle(
      keKutu.includes("Products created directly on the till still start with the till default (B); set their rate on the till.") && !/has no .* option/.test(keKutu),
      `C'de kasa notu: kasada açılan ürünler B ile başlar ("${keKutu.slice(0, 260)}")`,
    );
    denetle((await ayarOku(KES)) === "C", `veritabanında magaza.kdv = C (${await ayarOku(KES)})`);
    const keGunluk = await gunluk(KES);
    denetle(keGunluk.at(-1)?.detail === `${KES_ADI} · Mağazanın KDV'si: seçilmedi → C · %0 sıfır oranlı` && keGunluk.at(-1)?.user_id === k.kesMudur.id, `işlem geçmişinde müdürün satırı (${keGunluk.at(-1)?.detail})`);
    denetle(/Tax A/.test(await metinOf(kp.sayfa, `[data-urun-satiri='${u.towel}']`)), "listede kendi kodu \"Tax A\"");
    await ingilizce(kp.sayfa, "Ürünler (Kenya, C seçili)");
    await duzen(kp.sayfa, "Ürünler kutusu (Kenya, C) 320 px", ["[data-magaza-kdv-secim]"]);
    await ekran(kp.sayfa, "ke-urunler-c-320");
    // Ürün formu: KDV alanı KRA bölümünde
    await kp.sayfa.goto(`${BASE}${LISTE}/yeni`, { waitUntil: "networkidle" });
    await kp.sayfa.waitForSelector("[data-urun-formu='yeni']", { timeout: 30_000 });
    await kp.sayfa.click("[data-kra] summary");
    const keForm = await kp.sayfa.evaluate(() => {
      const s = document.querySelector("[data-urun-formu] [data-alan='vergiKodu']") as HTMLSelectElement | null;
      return {
        kra: document.querySelector("details[data-kra] summary")?.textContent?.replace(/\s+/g, " ").trim() ?? "",
        kraIcinde: !!s?.closest("details[data-kra]"),
        etiket: s ? (document.querySelector(`label[for='${s.id}']`)?.textContent?.trim() ?? "") : "",
        secenek: [...(s?.options ?? [])].map((o) => [o.value, o.textContent?.trim() ?? ""]),
        vatAlani: [...document.querySelectorAll("[data-urun-formu] label")].some((l) => l.textContent?.trim() === "VAT rate"),
      };
    });
    denetle(keForm.kra.startsWith("Tax authority (KRA) fields"), `formda KRA bölümü ("${keForm.kra}")`);
    denetle(keForm.kraIcinde && keForm.etiket === "Tax code" && !keForm.vatAlani, `vergi kodu KRA bölümünde "Tax code", fiyatların yanında "VAT rate" yok (${keForm.etiket})`);
    denetle(
      JSON.stringify(keForm.secenek) === JSON.stringify([["", "Branch default (C)"], ["B", "B · 16% standard rate"], ["C", "C · 0% zero-rated"], ["A", "A · exempt"]]),
      `formun seçenekleri, boşu mağazanın oranı C (${JSON.stringify(keForm.secenek)})`,
    );
    await ingilizce(kp.sayfa, "Ürün formu (Kenya)");
    await duzen(kp.sayfa, "Yeni ürün formu (Kenya, KRA açık) 320 px", ["[data-urun-formu] [data-alan='vergiKodu']"]);
    const keSig = await secimSigar(kp.sayfa, "[data-urun-formu] [data-alan='vergiKodu']");
    denetle(keSig.metin === "Branch default (C)" && keSig.gen <= keSig.ic, `Yeni ürün formu (Kenya) 320 px: boş seçeneğin yazısı kutuya sığar ("${keSig.metin}" ${keSig.gen} px, kutu ${keSig.ic} px)`);
    await ekran(kp.sayfa, "ke-urun-formu-320");
    // Seçimi kaldırma: kasanın varsayılanı geçer
    await urunlerAc(kp.sayfa);
    denetle(await kutudanSec(kp.sayfa, "", "Store VAT choice cleared; the till default (B) applies"), "seçim kaldırıldı: \"the till default (B) applies\"");
    denetle((await ayarOku(KES)) === null && !(await varMi(kp.sayfa, "[data-kdv-secilmedi]")), "veritabanında boş; Kenya'da uyarı yine yok (B geçer)");
    // Ülkenin tablosunda olmayan kayıt (eski ya da elle yazılmış; §7.1): kullanılmaz, ekran yeniden seçtirir
    await sql`INSERT INTO branch_settings (branch_id, grp, value, updated_by) VALUES (${KES}, ${AYAR}, ${sql.json({ varsayilan: "20" })}, 'e2e')
              ON CONFLICT (branch_id, grp) DO UPDATE SET value = EXCLUDED.value, same_as = NULL`;
    await urunlerAc(kp.sayfa);
    keKutu = await kutuMetni(kp.sayfa);
    denetle(
      keKutu.includes("The saved rate (20) is not one of this country's rates and is not used: choose again.") && (await degerOf(kp.sayfa, "[data-magaza-kdv-secim]")) === "" && (await ozellik(kp.sayfa, "[data-magaza-kdv]", "data-magaza-kdv")) === "",
      `tabloda olmayan kayıt (20): uyarı, seçim boş ("${keKutu.slice(0, 200)}")`,
    );
    await ingilizce(kp.sayfa, "Ürünler (Kenya, geçersiz kayıt)");
    await duzen(kp.sayfa, "Ürünler kutusu (Kenya, geçersiz kayıt) 320 px", ["[data-magaza-kdv-secim]"]);
    await ekran(kp.sayfa, "ke-urunler-gecersiz-320");
    denetle(await kutudanSec(kp.sayfa, "B", "Store VAT: B · 16% standard rate"), "geçersiz kayıttan sonra B seçildi");
    denetle(!/The saved rate/.test(await kutuMetni(kp.sayfa)) && (await ayarOku(KES)) === "B", `uyarı kalktı, veritabanında B (${await ayarOku(KES)})`);
    denetle((await gunluk(KES)).at(-1)?.detail === `${KES_ADI} · Mağazanın KDV'si: 20 → B · %16 genel oran`, `işlem geçmişinde eski geçersiz kayıt da yazılır (${(await gunluk(KES)).at(-1)?.detail})`);
    await kapat(kp);
    {
      const t = await oturumlu(k.kesMudur, TELEFON(768, 1024, "en-GB"));
      await urunlerAc(t.sayfa);
      await duzen(t.sayfa, "Ürünler kutusu (Kenya) 768 px", ["[data-magaza-kdv-secim]"]);
      await ekran(t.sayfa, "ke-urunler-768");
      await kapat(t);
    }

    // ── 6. Yetki ─────────────────────────────────────────────────────────────────────────────────────────────────
    console.log("6a. TRY müdürü · 768 px: Ürünler'de seçer; Şube ayarları'nı açamaz");
    const tm = await oturumlu(k.tryMudur, TELEFON(768, 1024));
    await urunlerAc(tm.sayfa);
    denetle((await varMi(tm.sayfa, "[data-magaza-kdv-secim]")) && !(await tm.sayfa.evaluate(() => (document.querySelector("[data-magaza-kdv-secim]") as HTMLSelectElement).disabled)), "müdürün kutusu açık (seçilebilir)");
    await duzen(tm.sayfa, "Ürünler kutusu (müdür) 768 px", ["[data-magaza-kdv-secim]"]);
    denetle(await kutudanSec(tm.sayfa, "10", "Mağazanın KDV'si: %10 indirimli oran"), "müdür %10 seçti");
    const g6 = await gunluk(TRY);
    denetle(g6.at(-1)?.user_id === k.tryMudur.id && g6.at(-1)?.detail === `${TRY_ADI} · Mağazanın KDV'si: %20 genel oran → %10 indirimli oran`, `işlem geçmişinde müdürün adıyla (${g6.at(-1)?.detail})`);
    denetle(await kutudanSec(tm.sayfa, "20", "Mağazanın KDV'si: %20 genel oran"), "müdür yeniden %20 seçti");
    await ekran(tm.sayfa, "tr-urunler-mudur-768");
    await tm.sayfa.goto(`${BASE}/panel/subeler/${TRY}`, { waitUntil: "networkidle" });
    denetle(new URL(tm.sayfa.url()).pathname === "/panel/bugun" && !(await varMi(tm.sayfa, "#magaza-kdv")), `müdür Şube ayarları'nı açamaz (${new URL(tm.sayfa.url()).pathname})`);
    await kapat(tm);

    console.log("6b. Personel · başka şubenin müdürü");
    const tp = await oturumlu(k.tryPersonel, TELEFON(320, 640));
    await tp.sayfa.goto(`${BASE}${LISTE}`, { waitUntil: "networkidle" });
    denetle(new URL(tp.sayfa.url()).pathname === "/panel/bugun" && !(await varMi(tp.sayfa, "[data-magaza-kdv]")), `personel Ürünler'i açamaz, Bugün'e döner (${new URL(tp.sayfa.url()).pathname})`);
    await tp.sayfa.goto(`${BASE}${BUL}`, { waitUntil: "networkidle" });
    await tp.sayfa.waitForSelector("[data-urun-bul]", { timeout: 30_000 }).catch(() => {});
    denetle((await varMi(tp.sayfa, "[data-urun-bul]")) && !(await varMi(tp.sayfa, "[data-magaza-kdv]")), "personelin Ürün bul'unda kutu yok");
    const tz = await oturumlu(k.tuzlaMudur, BILGISAYAR, TRY);
    await urunlerAc(tz.sayfa);
    const tzMain = await metinOf(tz.sayfa, "main");
    denetle(!(await varMi(tz.sayfa, "[data-magaza-kdv]")) && tzMain.includes("Bu şube kafe: ürün kataloğu yalnız mağazada tutulur."), `kafe müdürü mağaza çereziyle de kutuyu görmez, kendi şubesi (kafe) cümlesi ("${tzMain.slice(0, 120)}")`);
    const km = await oturumlu(k.kesMudur, BILGISAYAR, TRY);
    await urunlerAc(km.sayfa, `?sube=${TRY}`);
    const kmSec = (await secenekler(km.sayfa, "[data-magaza-kdv-secim]")).map(([d]) => d);
    denetle(JSON.stringify(kmSec) === JSON.stringify(["", "B", "C", "A"]), `Kenya müdürü Türkiye mağazasının çereziyle kendi mağazasının kutusunu görür (${JSON.stringify(kmSec)})`);
    // Sunucu eylemi doğrudan (eski sekme, elle istek): Türkiye mağazasının oranı ve işlem geçmişi değişmez
    if (eylemKimligi) {
      const gOnce = (await gunluk(TRY)).length;
      const ayarOnce = await ayarOku(TRY);
      const cagir = (s: Sayfa) =>
        s.evaluate(
          async ([id, sube, yol]) => {
            const r = await fetch(yol, { method: "POST", headers: { "Next-Action": id, "Content-Type": "text/plain;charset=UTF-8", Accept: "text/x-component" }, body: JSON.stringify([sube, "0"]) });
            return { durum: r.status, adres: new URL(r.url).pathname, metin: (await r.text()).slice(0, 4000) };
          },
          [eylemKimligi!, TRY, LISTE] as [string, string, string],
        );
      const rTz = await cagir(tz.sayfa);
      denetle(rTz.metin.includes(`Bu katalog ${TRY_ADI} şubesinin`), `kafe müdürünün doğrudan isteği reddedildi (${rTz.durum}; "${/Bu katalog[^"]*/.exec(rTz.metin)?.[0] ?? rTz.metin.slice(0, 120)}")`);
      const rKm = await cagir(km.sayfa);
      denetle(rKm.metin.includes(`Bu katalog ${TRY_ADI} şubesinin`), `Kenya müdürünün doğrudan isteği reddedildi (${rKm.durum}; "${/Bu katalog[^"]*/.exec(rKm.metin)?.[0] ?? rKm.metin.slice(0, 120)}")`);
      const rTp = await cagir(tp.sayfa);
      denetle(!/"ok":true/.test(rTp.metin), `personelin doğrudan isteği kabul edilmedi (${rTp.durum}, ${rTp.adres})`);
      denetle((await ayarOku(TRY)) === ayarOnce && (await gunluk(TRY)).length === gOnce, `Türkiye mağazasının oranı (${await ayarOku(TRY)}) ve işlem geçmişi değişmedi`);
    }
    await kapat(tp);
    await kapat(km);

    // ── 8. Kafe Tuzla ────────────────────────────────────────────────────────────────────────────────────────────
    console.log("8. Kafe Tuzla · yönetici · 1280 px");
    const ty = await oturumlu(k.yonetici, BILGISAYAR, "tuzla");
    for (const [yol, ad] of [
      [LISTE, "mağazanın Ürünler'i"],
      [BUL, "Ürün bul"],
      ["/panel/urunler", "kafenin Ürünler'i"],
    ] as const) {
      await ty.sayfa.goto(`${BASE}${yol}`, { waitUntil: "networkidle" });
      await ty.sayfa.waitForFunction(() => !!document.querySelector("main h1") && !/Yükleniyor…/.test(document.querySelector("main")?.textContent ?? ""), undefined, { timeout: 30_000 }).catch(() => {});
      const m = await metinOf(ty.sayfa, "main");
      denetle(new URL(ty.sayfa.url()).pathname === yol && m.length > 0, `Tuzla: ${ad} açılır (${new URL(ty.sayfa.url()).pathname})`);
      denetle(!(await varMi(ty.sayfa, "[data-magaza-kdv]")) && !m.includes("Mağazanın KDV'si") && !m.includes("Kasaya gitmeyen"), `Tuzla: ${ad} ekranında KDV kutusu yok`);
      if (yol === LISTE) denetle(m.includes("Bu şube kafe: ürün kataloğu yalnız mağazada tutulur."), "Tuzla: mağazanın Ürünler'i kafe cümlesi");
    }
    await duzen(ty.sayfa, "Tuzla kafenin Ürünler'i 1280 px", [], false);
    await ekran(ty.sayfa, "tuzla-kafe-urunler-1280");
    await kapat(ty);
    await kapat(tz);
    const kafeAyar = await sql<{ branch_id: string }[]>`SELECT branch_id FROM branch_settings WHERE grp = ${AYAR} AND branch_id NOT IN ${sql(SUBELER)}`;
    denetle(kafeAyar.length === 0, `magaza.kdv yalnız mağazalarda (başka şube: ${JSON.stringify(kafeAyar.map((r) => r.branch_id))})`);
    denetle((await menuHam("tuzla")) === tuzlaMenuOnce, "Tuzla'nın menü işareti deneme boyunca oynamadı");

    // ── 7. Düzen (1280 px) ───────────────────────────────────────────────────────────────────────────────────────
    console.log("7. Düzen · 1280 px");
    await urunlerAc(y.sayfa);
    await duzen(y.sayfa, "Ürünler (%20) 1280 px", ["[data-magaza-kdv-secim]"], false);
    if (ortu > 0) {
      await y.sayfa.goto(`${BASE}${LISTE}/${ortu}`, { waitUntil: "networkidle" });
      await y.sayfa.waitForSelector("[data-urun-formu='duzenle']", { timeout: 30_000 }).catch(() => {});
      await duzen(y.sayfa, "Ürün sayfası (Türkiye) 1280 px", ["[data-urun-formu] [data-alan='vergiKodu']"], false);
      await ekran(y.sayfa, "tr-urun-sayfasi-1280");
    }
    await kapat(y);
  } finally {
    for (const x of baglamlar) await x.close().catch(() => {});
    await tarayici.close();
    if (sunucu) await sunucuyuKapat(sunucu);
    await sql.end();
    const { getDb } = await import("../src/server/db");
    await getDb().$client.end().catch(() => {});
  }
  console.log(`\n${adim} adım, ${hatalar.length} hata`);
  if (hatalar.length) {
    console.log(`- ${hatalar.join("\n- ")}`);
    process.exit(1);
  }
  console.log("Hepsi geçti.");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
