/**
 * Mağazanın Ürünler ve Ürün bul ekranlarının gerçek tarayıcı denemesi (KP-23; docs/PERAKENDE-KATALOG.md §9). Panelin derlenmiş
 * hali (`next build`) kendi portunda ve kendi veritabanında açılır; Chromium (Playwright) yönetici, müdür, personel ve Tuzla'nın
 * müdürüyle, kasa KP-46b'nin imzalı ucuyla (testlerin imza yardımcısı):
 *
 * 1. Yönetici (1280 px) yeni ürün ekler: nitelikler satır satır (biri eklenip kaldırılır), kategori önerili, alış maliyeti;
 *    barkodun sağlama hanesi tutmazsa uyarı çıkar ama kayıt engellenmez; KRA alanları kapalı bölümde.
 * 2. Müdür (1280 px) ürünü bulur: formunda, sayfasının HTML'inde ve listede alış maliyeti yok.
 * 2b. Formdayken okutma: Ad ya da Kategori kutusu odaktayken okutulan barkod o kutuya yazılmaz, formu kaydetmez (ürünün rev'i
 *    aynı); kod Barkod alanına gider. Yeni ürün formunda da kayıt olmaz.
 * 3. Klavye gibi okuyucu: arama kutusuna okutulan barkod ürünü doğrudan açar (çeşitleri görünür); kutu odakta değilken de.
 *    Elle yazılan stok kodu ürünü doğrudan açmaz, listeyi süzer (stok kodu başıyla aranır).
 * 4. Toplu %10 indirim (süzgecin tamamı): önizleme (eski → yeni), uygula; ürün geçmişinde eski → yeni.
 * 4b. Az kalan eşiği: ürün formundan ve toplu işlemden (ürünün sürümü artmaz); kasanın özeti gelince (6. adımdan sonra) Stok
 *    özetinin Az kalan süzgeci ürünün eşiğiyle, mağazanın eşiği kutudan değişince yeni sayıyla.
 * 5. Arşiv: onay penceresiyle; ürün açık listeden düşer, arşiv süzgecinde görünür.
 * 6. Personel (320 px) Ürün bul: kutu açılışta odakta; fiyat, çeşitler, stok (kasanın imzalı ucuyla gönderilen özet), son
 *    okutulanlar; adıyla arama (ad ve renk, stoklu liste, karttan geri dönüş); bilinmeyen barkod "kataloğda yok" (personelde Ürün ekle yok, müdürde barkodla); arşivdeki ürün "Arşivde".
 * 7. Açık tam sayım: personel "stok gizli" görür, müdür adedi görür. Kategori sayımında kategorilerin dışındaki ürün görünür; o
 *    ürün sayıma okutulunca personele o da gizlenir.
 * 7b. Son bilinen yer ve deneme stoğu: uygulanan sayımların raf notu kartta ve çeşitte (mağaza ve uzun adlı depo), yalnız deneme özeti
 *    varken "Deneme stoğu" ve yerlere dağılım; 320 ve 360 px, iki dil, açık ve koyu; açık sayımda personelde adet yok, yer var;
 *    sayım ekranında Raf notu'nun ipucu.
 * 7c. Yerin yazılması (360 × 640, 768 × 1024 ve 1280 px, iki dil): iki raftan birini düzeltme, pencere açıkken okutma; uygulanmış
 *    sayımda yanlış rafı 80 üründe değiştirme; 80 ürünlük transferin raf notlarını taşıma (çıktığı yerde stoğu kalan işaretsiz); sayım
 *    ekranında raf düğmesine basıp hemen okutma, 31 dakika sonra boş kutu. Sayımların okutmaları, belgeleri ve satırları aynı kalır.
 * 8. Personel Ürünler'i açamaz; menüsünde Ürün bul var, Ürünler yok.
 * 9. Tuzla (kafe): mağaza yolları tek cümle, menüde mağaza ekranı yok.
 * 10. Toplu içe aktarma (KP-21; §10): Ürünler başlığında "Import" yönetici ve müdürde; personel içe aktarma sayfasından
 *    yönlendirilir, Tuzla tek cümle görür. Katalog indirme: müdürünkinde Cost yok, yöneticininkinde var, başlıklarda Türkçe
 *    harf yok; aynı dosya yeniden yüklenince "Nothing to change". 320, 768 ve 1280 px'te hatalı 20 satırlık XLSX önizlenir
 *    (hata nedenleri görünür; onay penceresi de denetlenir); 768 px'te BOM'lu ";" ayıraçlı CSV önizlenir. 1280 px'te 3.500
 *    satırlık XLSX: önizleme, onay penceresinin sayıları, uygula, sonuç, hatalı satırlar dosyası (Error sütunu), geri alma;
 *    ürün geçmişinde içe aktarma rozeti. 320 px'te katalog önizlemeden sonra değişince hata ve "Preview again" görünür alanda,
 *    odak düğmede. `?aktarma=` görünümünde "Choose another file" ile seçilen dosya önizlenir, adres yeni taslağı gösterir.
 *    Türkçe şubede "Son içe aktarmalar"ın "Aç"ı da 44 px.
 * 12. Etiket (KP-52; §9.10): süzgecin tamamı ve seçilenler; sayfa sayısı boy, kopya ve başlangıçla değişir; barkodsuz ürüne
 *    mağaza içi kod verilir, sağlaması tutmayan kod nedeniyle, fiyatı 0 olan ürün adıyla, adı küçük etikete sığmayan ürün sığdığı boyla yazar; PDF iner. Tuzla'nın hesabına uç kapalı.
 *    İndirimdeki ürün sayılır, eski fiyat seçeneği kapalı gelir ve istekle gider; formda fiyat düşünce eski fiyat önerisi yalnız alanı doldurur.
 * 11. Düzen: 320, 768 ve 1280 px'te yatay taşma yok, dokunmatik hedefler en az 44 px; İngilizce şubede Türkçe harf yok.
 *
 *   createdb lm_urun_e2e
 *   DATABASE_URL=postgres://localhost/lm_urun_e2e npx tsx scripts/predeploy.ts   # göçler ve başlangıç verisi (yerel)
 *   npx next build        # Turbopack: Tailwind yalnız Turbopack'in yükleyicisinde (next.config.ts); `--webpack` derlemesi
 *                         # biçimsiz çizer ve 44 px denetimi anlamsız olur
 *   E2E_DATABASE_URL=postgres://localhost/lm_urun_e2e npx tsx scripts/magaza-urun-e2e.ts
 *
 * Seçenekler (ortam): E2E_PORT (3921), E2E_KANAL (chrome: kurulu Chrome), E2E_EKRAN (ekran görüntülerinin klasörü; verilmezse alınmaz). Playwright panelin
 * bağımlılığı değil: projede yoksa NODE_PATH'teki kurulum kullanılır. Saf kurallar tests/magaza-urun.test.ts, veri katmanı
 * ve eylemler tests/magaza-urun-db.test.ts.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import ExcelJS from "exceljs";
import postgres from "postgres";

import { yalnizBuAdres } from "../src/server/db/adres";
import { isLocalDbUrl } from "./test-db";

const root = process.cwd();
const yukle = createRequire(join(root, "package.json"));

const DB_URL = process.env.E2E_DATABASE_URL?.trim();
const PORT = Number(process.env.E2E_PORT ?? 3921);
const BASE = `http://localhost:${PORT}`;
const EKRAN = process.env.E2E_EKRAN?.trim() || null;
const SUBE = "e2e-urun";
const KASA = "KASA-e2e-urunekrani";
const LISTE = "/panel/magaza/urunler";
const BUL = "/panel/magaza/urun-bul";
const ICE = "/panel/magaza/urunler/ice-aktar";
const EPOSTALAR = ["e2e-urun-yonetici@ornek.test", "e2e-urun-mudur@ornek.test", "e2e-urun-personel@ornek.test", "e2e-urun-tuzla@ornek.test"];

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
  content(): Promise<string>;
  evaluate<T, A = undefined>(f: (a: A) => T | Promise<T>, a?: A): Promise<T>;
  waitForFunction<A>(f: (a: A) => unknown, a?: A, o?: Record<string, unknown>): Promise<unknown>;
  waitForURL(re: RegExp, o?: Record<string, unknown>): Promise<void>;
  waitForSelector(s: string, o?: Record<string, unknown>): Promise<unknown>;
  click(s: string, o?: Record<string, unknown>): Promise<void>;
  keyboard: { type(t: string, o?: { delay?: number }): Promise<void>; press(k: string): Promise<void> };
  fill(s: string, v: string): Promise<void>;
  selectOption(s: string, v: string): Promise<unknown>;
  setViewportSize(v: { width: number; height: number }): Promise<void>;
  screenshot(o: Record<string, unknown>): Promise<unknown>;
  on(olay: "pageerror", f: (e: Error) => void): void;
  $$(s: string): Promise<Oge[]>;
  setInputFiles(s: string, f: { name: string; mimeType: string; buffer: Buffer }): Promise<void>;
  waitForEvent(olay: "download", o?: Record<string, unknown>): Promise<Indirme>;
  waitForEvent(olay: "filechooser", o?: Record<string, unknown>): Promise<DosyaSecici>;
  close(): Promise<void>;
}
interface DosyaSecici {
  setFiles(f: { name: string; mimeType: string; buffer: Buffer }): Promise<void>;
}
interface Indirme {
  suggestedFilename(): string;
  path(): Promise<string | null>;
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
  role: "admin" | "manager" | "staff";
  sv: number;
}

async function hazirla(sql: postgres.Sql): Promise<{ yonetici: Kisi; mudur: Kisi; personel: Kisi; tuzla: Kisi; urun: Map<string, number> }> {
  const belgeler = sql`SELECT id FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM magaza_stok_bolum_hareketleri WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM magaza_stok_cihazlari WHERE belge_id IN (${belgeler})`;
  await sql`DELETE FROM magaza_stok_belge_satirlari WHERE belge_id IN (${belgeler})`;
  await sql`DELETE FROM magaza_stok_okutmalari WHERE belge_id IN (${belgeler})`;
  await sql`DELETE FROM magaza_stok_raf_kayitlari WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM magaza_depolari WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM magaza_stok_ozetleri WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM perakende_ice_aktarma_urunleri WHERE aktarma_id IN (SELECT id FROM perakende_ice_aktarmalar WHERE branch_id = ${SUBE})`;
  await sql`DELETE FROM perakende_ice_aktarmalar WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM perakende_urun_gecmisi WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM perakende_urunler WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM branch_settings WHERE branch_id = ${SUBE}`;
  await sql`DELETE FROM users WHERE email IN ${sql(EPOSTALAR)}`;
  await sql`DELETE FROM branches WHERE id = ${SUBE}`;
  await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order, country, currency, business_type, sector, locale, features)
            VALUES (${SUBE}, 'Westlands E2E', 'fiziksel', 'asilpos', true, 43, 'KE', 'KES', 'perakende', 'ev_yasam', 'en', ${sql.array(["barkod", "varyant", "stok", "malkabul", "sayim", "etiket"])})`;
  // Tuzla (kafe): başlangıç verisinde yoksa eklenir (yalnız bu yerel veritabanı)
  await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order, country, currency, business_type, locale, features)
            VALUES ('tuzla', 'Tuzla', 'fiziksel', 'asilpos', true, 0, 'TR', 'TRY', 'kafe', 'tr', ${sql.array(["siparis", "garson"])}) ON CONFLICT (id) DO NOTHING`;
  const kisi = async (name: string, email: string, role: Kisi["role"], sube: string | null = SUBE): Promise<Kisi> => {
    const [r] = await sql<{ id: number; session_version: number }[]>`
      INSERT INTO users (name, email, role, branch_id, password_hash) VALUES (${name}, ${email}, ${role}, ${sube}, 'x') RETURNING id, session_version`;
    return { id: r.id, name, role, sv: r.session_version };
  };
  const yonetici = await kisi("Amani", EPOSTALAR[0], "admin", null);
  const mudur = await kisi("Wanjiru", EPOSTALAR[1], "manager");
  const personel = await kisi("Otieno", EPOSTALAR[2], "staff");
  const tuzla = await kisi("Ayşe", EPOSTALAR[3], "manager", "tuzla");
  // Bir nevresim grubu (üç renk), havlular ve perdeler: 3 + 30 ürün, iki sayfa değil (sayfa 50)
  const nevresim = ["Beige", "Grey", "White"].map((renk, i) => ({
    branch_id: SUBE,
    ad: "Duvet Cover",
    barkod: barkodOf(i + 1),
    sku: `DC-200-${renk.slice(0, 3).toUpperCase()}`,
    grup_kodu: "DC-200",
    nitelikler: sql.json([
      { name: "Colour", value: renk },
      { name: "Size", value: "200x220" },
    ]),
    kategori_yolu: "Bedroom > Bed Linen > Duvet Covers",
    satis_birimi: "adet",
    fiyat: 4_990_00,
    alis_maliyeti: 2_100_00,
  }));
  const obur = Array.from({ length: 30 }, (_, i) => ({
    branch_id: SUBE,
    ad: i % 2 ? `Bath Towel ${i + 1}` : `Linen Curtain ${i + 1}`,
    barkod: barkodOf(i + 10),
    sku: `MC-${String(i + 10).padStart(3, "0")}`,
    grup_kodu: null,
    nitelikler: sql.json([{ name: "Colour", value: "Sand" }]),
    kategori_yolu: i % 2 ? "Bath > Towels" : "Living > Curtains",
    satis_birimi: "adet",
    fiyat: 1_250_00 + i * 100_00,
    alis_maliyeti: 500_00,
  }));
  const ids = await sql<{ id: number; barkod: string }[]>`INSERT INTO perakende_urunler ${sql([...nevresim, ...obur])} RETURNING id, barkod`;
  return { yonetici, mudur, personel, tuzla, urun: new Map(ids.map((x) => [x.barkod, x.id])) };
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

async function oturumlu(tarayici: Tarayici, imzala: (k: Kisi) => Promise<string>, cerez: string, subeCerezi: string, k: Kisi, o: Record<string, unknown>, sube = SUBE): Promise<{ baglam: Baglam; sayfa: Sayfa }> {
  const baglam = await tarayici.newContext(o);
  const guvenli = cerez.startsWith("__Host-");
  await baglam.addCookies([
    { name: cerez, value: await imzala(k), url: guvenli ? BASE.replace(/^http:/, "https:") : BASE, httpOnly: true, secure: guvenli, sameSite: "Lax" },
    // Yöneticinin seçili şubesi (müdür ve personel kendi şubesine bağlı: çerez yok sayılır)
    { name: subeCerezi, value: sube, url: BASE, sameSite: "Lax" },
  ]);
  const sayfa = await baglam.newPage();
  sayfa.on("pageerror", (e) => hatalar.push(`sayfa hatası (${k.name}): ${e.message}`));
  return { baglam, sayfa };
}

/** Yatay taşma yok; ekranın ve açık pencerenin görünür hedefleri en az 44 px (dokunmatikte) */
async function duzen(sayfa: Sayfa, ad: string, dokunmatik = true): Promise<void> {
  const d = await sayfa.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  denetle(d.sw <= d.cw, `${ad}: yatay taşma yok (${d.sw} / ${d.cw} px)`);
  if (!dokunmatik) return;
  const kucuk: string[] = [];
  const pencere = await sayfa.evaluate(() => !!document.querySelector("dialog[open]"));
  if (pencere) {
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
  const alan = pencere
    ? ["dialog[open]"]
    : [
        "[data-urun-listesi]",
        "[data-toplu-cubugu]",
        "form[role=search]",
        "[data-durum-suzgeci]",
        "[data-sayfalama]",
        "[data-urun-formu]",
        "[data-cesitler]",
        "[data-urun-bul]",
        "[data-kategori-agaci]",
        "[data-ice-onizleme]",
        "[data-ice-sayac]",
        "[data-ice-hata-satiri]",
        "[data-ice-degisiklik]",
        "[data-ice-gecmis]",
        "[data-az-varsayilan]",
        "[data-son-raflar]",
      ];
  // Onay kutusunun ve seçeneğin dokunulan yeri etiketidir
  const hedef = [
    ...alan.flatMap((a) => [`${a} button`, `${a} a`, `${a} input:not([type=hidden]):not([type=checkbox]):not([type=radio])`, `${a} select`, `${a} textarea`, `${a} summary`, `${a} label:has(input[type=checkbox], input[type=radio])`]),
    ...(pencere ? [] : ["main [data-yeni-urun]", "main [data-arsiv-dugmesi]", "main [data-ice-aktar]", "main [data-ice-uygula]", "main [data-ice-dosya-sec]", "main [data-ice-katalog-indir]", "main [data-raf-sil]", "main [data-raf-notlarini-tasi]", "main [data-raf-notunu-degistir]"]),
  ].join(", ");
  for (const o of await sayfa.$$(hedef)) {
    if (!(await o.isVisible())) continue;
    const k = await o.boundingBox();
    if (k && k.width > 0 && (k.height < 43.5 || k.width < 43.5)) kucuk.push(`${await o.evaluate((e) => e.getAttribute("aria-label") ?? e.textContent?.trim().slice(0, 20) ?? e.tagName)} ${Math.round(k.width)}x${Math.round(k.height)}`);
  }
  denetle(kucuk.length === 0, `${ad}: dokunmatik hedefler en az 44 px${kucuk.length ? ` (küçük: ${kucuk.join(", ")})` : ""}`);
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

/** Genişlikler: telefon ve tablet dokunmatik (kaba işaretçi: hedefler 44 px), bilgisayar fareyle */
const GENISLIKLER = [
  { w: 320, o: TELEFON(320, 640), dokunmatik: true },
  { w: 768, o: { ...TELEFON(768, 1024) }, dokunmatik: true },
  { w: 1280, o: BILGISAYAR, dokunmatik: false },
] as const;

/** Okuyucu gibi: karakterler hızlı ve Enter */
async function okuyucu(sayfa: Sayfa, kod: string): Promise<void> {
  await sayfa.keyboard.type(kod, { delay: 5 });
  await sayfa.keyboard.press("Enter");
}

const XLSX_TURU = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** İçe aktarmanın deneme dosyası: "Products" sayfası, başlık ve satırlar */
async function xlsx(basliklar: string[], satirlar: unknown[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Products");
  ws.addRow(basliklar);
  for (const r of satirlar) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Düğmeyle indirilen .xlsx: tarayıcının indirmesi beklenir, exceljs ile okunur */
async function indir(sayfa: Sayfa, secici: string): Promise<{ ad: string; bayt: Buffer; wb: ExcelJS.Workbook }> {
  const [d] = await Promise.all([sayfa.waitForEvent("download", { timeout: 30_000 }), sayfa.click(secici)]);
  const yol = await d.path();
  if (!yol) throw new Error(`İndirme yok: ${secici}`);
  const bayt = readFileSync(yol);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bayt as unknown as ArrayBuffer);
  return { ad: d.suggestedFilename(), bayt, wb };
}

/** Kitabın ilk satırı (başlıklar) */
const basliklarOf = (wb: ExcelJS.Workbook, sayfa = "Products") => ((wb.getWorksheet(sayfa)?.getRow(1).values ?? []) as unknown[]).slice(1).map(String);

/** Dosyayı seçer (gizli input) ve önizlemeyi bekler */
async function dosyaYukle(sayfa: Sayfa, ad: string, mimeType: string, buffer: Buffer): Promise<void> {
  await sayfa.waitForSelector("[data-ice-dosya-input]", { state: "attached" });
  await sayfa.setInputFiles("[data-ice-dosya-input]", { name: ad, mimeType, buffer });
  await sayfa.waitForSelector("[data-ice-onizleme]", { timeout: 60_000 });
}

const sayacOf = (sayfa: Sayfa, ad: string) => sayfa.evaluate((x) => Number(document.querySelector(`[data-ice-sayac='${x}']`)?.getAttribute("data-n") ?? -1), ad);

const metinOf = (sayfa: Sayfa, s: string) => sayfa.evaluate((x) => document.querySelector(x)?.textContent ?? "", s);
const metinlerOf = (sayfa: Sayfa, s: string) => sayfa.evaluate((x) => [...document.querySelectorAll(x)].map((e) => (e.textContent ?? "").replace(/\s+/g, " ").trim()), s);
const varMi = (sayfa: Sayfa, s: string) => sayfa.evaluate((x) => !!document.querySelector(x), s);
const ozellik = (sayfa: Sayfa, s: string, a: string) => sayfa.evaluate(([x, y]) => document.querySelector(x)?.getAttribute(y) ?? null, [s, a] as [string, string]);

async function main() {
  if (!DB_URL) {
    console.error("E2E_DATABASE_URL tanımlı değil (bu bilgisayardaki, göçleri uygulanmış bir veritabanı).");
    process.exit(2);
  }
  if (!isLocalDbUrl(DB_URL)) {
    console.error("E2E_DATABASE_URL bu bilgisayardaki bir Postgres olmalı: deneme şube, kişi ve ürün yazar.");
    process.exit(2);
  }
  let pw: { chromium: { launch(o?: { channel?: string }): Promise<Tarayici> } };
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
  const { BRANCH_COOKIE } = await import("../src/lib/branches");
  const imzala = (k: Kisi) => session.signSession({ sub: String(k.id), name: k.name, role: k.role, sv: k.sv });

  /** Üç genişlikte düzen ve dil: her genişlik kendi bağlamında (telefon ve tablet dokunmatik), aynı adres */
  const ucGenislik = async (k: Kisi, adres: string, ad: string, hazir?: (s: Sayfa) => Promise<void>) => {
    for (const g of GENISLIKLER) {
      const x = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, BRANCH_COOKIE, k, g.o);
      await x.sayfa.goto(`${BASE}${adres}`, { waitUntil: "networkidle" });
      if (hazir) await hazir(x.sayfa);
      await duzen(x.sayfa, `${ad} ${g.w} px`, g.dokunmatik);
      await ekran(x.sayfa, `${ad.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/[^A-Za-z0-9]+/g, "-").toLowerCase()}-${g.w}`);
      if (g.w === 320) await ingilizce(x.sayfa, ad);
      await x.baglam.close();
    }
  };

  const sql = postgres(DB_URL, { max: 2, onnotice: () => {} });
  const env = { ...yalnizBuAdres(DB_URL), AUTH_SECRET, ADMIN_2FA_OPTIONAL: "1" };
  let sunucu: ChildProcess | null = null;
  const tarayici = await pw.chromium.launch({ channel: process.env.E2E_KANAL?.trim() || undefined });

  /** Kasanın imzalı isteği (KP-46b): testlerin imza yardımcısıyla */
  const kasa = async (yol: string, govde: unknown) => {
    const u = new URL(`${BASE}${yol}`);
    const metin = JSON.stringify(govde);
    const h = signedHeaders(KASA_ANAHTARI, "POST", u, metin, Date.now());
    const r = await fetch(u, { method: "POST", headers: { ...h, "content-type": "application/json" }, body: metin });
    return { durum: r.status, govde: (await r.json().catch(() => null)) as Record<string, unknown> | null };
  };
  const urunOku = async (id: number) =>
    (await sql<{ fiyat: number; liste_fiyati: number | null; alis_maliyeti: number | null; arsivlendi_at: Date | null; nitelikler: { name: string; value: string }[]; kategori_yolu: string | null; rev: number; az_esigi: number | null }[]>`
      SELECT fiyat, liste_fiyati, alis_maliyeti, arsivlendi_at, nitelikler, kategori_yolu, rev, az_esigi FROM perakende_urunler WHERE id = ${id}`)[0];

  try {
    console.log("Veri: şube, dört kişi, 33 ürün, kasanın anahtarı");
    const { yonetici, mudur, personel, tuzla, urun } = await hazirla(sql);
    const { putBranchSetting } = await import("../src/server/branch-settings");
    const db = (await import("../src/server/db")).getDb();
    await db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, SUBE, { secret: KASA_ANAHTARI }, "e2e"));
    sunucu = sunucuyuAc(env);
    await bekle(async () => (await fetch(`${BASE}/giris`, { redirect: "manual" })).status < 500, 60_000, "sunucu açılmadı");
    console.log(`Sunucu ${BASE}, Chromium ${tarayici.version()}`);
    const bej = urun.get(barkodOf(1))!;
    const gri = urun.get(barkodOf(2))!;

    // 1. Yönetici yeni ürün ekler
    console.log("1. Yeni ürün (yönetici, 1280 px)");
    const y = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, BRANCH_COOKIE, yonetici, BILGISAYAR);
    await y.sayfa.goto(`${BASE}${LISTE}`, { waitUntil: "networkidle" });
    denetle((await ozellik(y.sayfa, "[data-liste-toplam]", "data-liste-toplam")) === "33", "listede 33 ürün");
    const agac = await y.sayfa.evaluate(() => [...document.querySelectorAll("[data-kategori-agaci] [data-kategori]")].map((a) => a.textContent?.replace(/\s+/g, " ").trim()));
    denetle(agac.some((x) => /Bedroom\s*3/.test(x ?? "")) && agac.some((x) => /Bath\s*15/.test(x ?? "")), `kategori ağacı sayılarıyla (${JSON.stringify(agac)})`);
    await y.sayfa.click("main [data-yeni-urun]");
    await y.sayfa.waitForURL(/\/urunler\/yeni$/);
    await y.sayfa.waitForSelector("[data-urun-formu='yeni']");
    denetle(await varMi(y.sayfa, "[data-alan='alisMaliyeti']"), "yöneticinin formunda alış maliyeti var");
    denetle((await y.sayfa.evaluate(() => (document.querySelector("details[data-kra]") as HTMLDetailsElement | null)?.open)) === false, "KRA alanları kapalı bölümde");
    await y.sayfa.fill("[data-alan='ad']", "Table Runner");
    await y.sayfa.fill("[data-alan='barkod']", "6290000009998");
    await y.sayfa.waitForSelector("[data-barkod-uyarisi]");
    denetle(/check digit/i.test(await metinOf(y.sayfa, "[data-barkod-uyarisi]")), `sağlama hanesi tutmayan barkodda uyarı ("${await metinOf(y.sayfa, "[data-barkod-uyarisi]")}")`);
    await y.sayfa.fill("[data-alan='sku']", "TR-40");
    await y.sayfa.fill("[data-alan='kategoriYolu']", "Dining > Table Linen");
    const oneriler = await y.sayfa.evaluate(() => [...document.querySelectorAll("[data-urun-formu] datalist option")].map((o) => (o as HTMLOptionElement).value));
    denetle(oneriler.includes("Bedroom > Bed Linen > Duvet Covers"), "kategori önerileri ağaçtan");
    for (let i = 0; i < 3; i++) await y.sayfa.click("[data-nitelik-ekle]");
    await y.sayfa.fill("[data-nitelik-adi='0']", "Colour");
    await y.sayfa.fill("[data-nitelik-degeri='0']", "Sand");
    await y.sayfa.fill("[data-nitelik-adi='1']", "Pattern");
    await y.sayfa.fill("[data-nitelik-degeri='1']", "Plain");
    await y.sayfa.fill("[data-nitelik-adi='2']", "Size");
    await y.sayfa.fill("[data-nitelik-degeri='2']", "40x180");
    await y.sayfa.click("[data-nitelik-kaldir='1']");
    await y.sayfa.fill("[data-alan='fiyat']", "2,500");
    await y.sayfa.fill("[data-alan='alisMaliyeti']", "1100");
    await y.sayfa.click("[data-kra] summary");
    await y.sayfa.selectOption("[data-alan='vergiKodu']", "B");
    await ucGenislik(yonetici, `${LISTE}/yeni`, "Yeni ürün formu", async (s) => {
      await s.click("[data-nitelik-ekle]");
      await s.click("[data-nitelik-ekle]");
      await s.fill("[data-alan='barkod']", "6290000009998");
      await s.waitForSelector("[data-barkod-uyarisi]");
      await s.click("[data-kra] summary");
    });
    await y.sayfa.click("[data-urun-kaydet]");
    await y.sayfa.waitForURL(/\/urunler\/\d+$/, { timeout: 20_000 });
    const yeni = Number(/(\d+)$/.exec(y.sayfa.url())![1]);
    const yr = await urunOku(yeni);
    denetle(yr.fiyat === 2_500_00 && yr.alis_maliyeti === 1_100_00 && yr.kategori_yolu === "Dining > Table Linen", `ürün kaydedildi, sağlama uyarısı engellemedi (fiyat ${yr.fiyat}, maliyet ${yr.alis_maliyeti})`);
    denetle(JSON.stringify(yr.nitelikler) === JSON.stringify([{ name: "Colour", value: "Sand" }, { name: "Size", value: "40x180" }]), `nitelikler satır satır, kaldırılan yok (${JSON.stringify(yr.nitelikler)})`);
    await y.sayfa.waitForSelector("[data-urun-sayfasi]");
    denetle(/Added/.test(await metinOf(y.sayfa, "[data-gecmis]")), "geçmişte eklendi");

    // 2. Müdür ürünü bulur: maliyet yok
    console.log("2. Müdür (1280 px): maliyet yok");
    const m = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, BRANCH_COOKIE, mudur, BILGISAYAR);
    await m.sayfa.goto(`${BASE}${LISTE}?q=runner`, { waitUntil: "networkidle" });
    denetle(await varMi(m.sayfa, `[data-urun-satiri="${yeni}"]`), "müdür ürünü adıyla bulur");
    const listeHtml = await m.sayfa.content();
    denetle(!/alisMaliyeti|110000/.test(listeHtml), "listenin HTML'inde maliyet yok");
    await m.sayfa.goto(`${BASE}${LISTE}/${yeni}`, { waitUntil: "networkidle" });
    await m.sayfa.waitForSelector("[data-urun-formu='duzenle']");
    const sayfaHtml = await m.sayfa.content();
    denetle(!(await varMi(m.sayfa, "[data-alan='alisMaliyeti']")) && !/alisMaliyeti|110000|1,100/.test(sayfaHtml), "müdürün formunda, sayfasında ve HTML'inde alış maliyeti yok");
    await ucGenislik(mudur, `${LISTE}/${yeni}`, "Ürün sayfası (müdür)", async (s) => {
      await s.click("[data-kra] summary");
    });

    // 2b. Formdayken okutma: odaktaki kutuya yazılmaz, form kaydedilmez; kod Barkod alanına gider
    console.log("2b. Formdayken okutma (müdür)");
    const once = await urunOku(yeni);
    const adOnce = (await sql<{ ad: string }[]>`SELECT ad FROM perakende_urunler WHERE id = ${yeni}`)[0].ad;
    await m.sayfa.click("[data-alan='ad']");
    await okuyucu(m.sayfa, barkodOf(5));
    await m.sayfa.waitForSelector("[data-okutma-bilgisi='barkod']", { timeout: 5_000 }).catch(() => {});
    await new Promise((r) => setTimeout(r, 1_500));
    const formDegeri = (alan: string) => m.sayfa.evaluate((a) => (document.querySelector(`[data-alan='${a}']`) as HTMLInputElement).value, alan);
    denetle((await formDegeri("ad")) === adOnce && (await formDegeri("barkod")) === barkodOf(5), `Ad kutusundayken okutma: ad aynı, kod Barkod alanında ("${await formDegeri("ad")}", "${await formDegeri("barkod")}")`);
    await m.sayfa.click("[data-alan='kategoriYolu']");
    await okuyucu(m.sayfa, barkodOf(6));
    await new Promise((r) => setTimeout(r, 1_500));
    denetle((await formDegeri("kategoriYolu")) === "Dining > Table Linen" && (await formDegeri("barkod")) === barkodOf(6), `Kategori kutusundayken okutma: kategori aynı ("${await formDegeri("kategoriYolu")}")`);
    // Elle yazıp Enter de kaydetmez (yalnız Kaydet düğmesi)
    await m.sayfa.click("[data-alan='ad']");
    await m.sayfa.keyboard.press("Enter");
    await new Promise((r) => setTimeout(r, 1_000));
    const sonra = await urunOku(yeni);
    const adSonra = (await sql<{ ad: string }[]>`SELECT ad FROM perakende_urunler WHERE id = ${yeni}`)[0].ad;
    denetle(sonra.rev === once.rev && adSonra === adOnce && sonra.kategori_yolu === once.kategori_yolu && !(await varMi(m.sayfa, "[data-kaydedildi]")), `form kaydedilmedi (rev ${once.rev} → ${sonra.rev}, ad "${adSonra}")`);
    await ingilizce(m.sayfa, "Ürün formu (okutma bilgisi)");
    // Yeni ürün formu: Ad kutusundayken okutma formu göndermez
    const sayiOnce = (await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM perakende_urunler WHERE branch_id = ${SUBE}`)[0].n;
    await m.sayfa.goto(`${BASE}${LISTE}/yeni`, { waitUntil: "networkidle" });
    await m.sayfa.fill("[data-alan='ad']", "Cushion");
    await m.sayfa.click("[data-alan='ad']");
    await okuyucu(m.sayfa, barkodOf(7));
    await new Promise((r) => setTimeout(r, 1_500));
    const sayiSonra = (await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM perakende_urunler WHERE branch_id = ${SUBE}`)[0].n;
    denetle(m.sayfa.url().endsWith(`${LISTE}/yeni`) && sayiSonra === sayiOnce && (await formDegeri("ad")) === "Cushion" && (await formDegeri("barkod")) === barkodOf(7), "yeni ürün formunda okutma: kayıt yok, kod Barkod alanında");

    // 3. Okuyucu: arama kutusuna okutulan barkod ürünü açar; kutu odakta değilken de
    console.log("3. Okuyucu ile arama");
    await m.sayfa.goto(`${BASE}${LISTE}`, { waitUntil: "networkidle" });
    await m.sayfa.click("[data-urun-ara]");
    await okuyucu(m.sayfa, barkodOf(1));
    await m.sayfa.waitForURL(new RegExp(`/urunler/${bej}$`), { timeout: 15_000 });
    await m.sayfa.waitForSelector("[data-cesitler]");
    denetle((await ozellik(m.sayfa, "[data-cesitler]", "data-cesitler")) === "2", "okutulan barkod ürünü açtı; aynı gruptaki iki çeşit görünür");
    await m.sayfa.goto(`${BASE}${LISTE}`, { waitUntil: "networkidle" });
    await m.sayfa.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await okuyucu(m.sayfa, barkodOf(2));
    await m.sayfa.waitForURL(new RegExp(`/urunler/${gri}$`), { timeout: 15_000 }).catch(() => {});
    denetle(m.sayfa.url().endsWith(`/urunler/${gri}`), "kutu odakta değilken okutulan barkod da ürünü açar");
    // Ad araması listeyi süzer
    await m.sayfa.goto(`${BASE}${LISTE}`, { waitUntil: "networkidle" });
    await m.sayfa.fill("[data-urun-ara]", "towel");
    await m.sayfa.click("[data-urun-ara-dugme]");
    await m.sayfa.waitForURL(/\?q=towel/, { timeout: 15_000 });
    await m.sayfa.waitForSelector("[data-liste-toplam='15']", { timeout: 15_000 }).catch(() => {});
    denetle((await ozellik(m.sayfa, "[data-liste-toplam]", "data-liste-toplam")) === "15", "ad araması: 15 havlu");
    await ucGenislik(mudur, `${LISTE}?q=towel`, "Ürünler listesi (arama)", async (s) => {
      await s.click("[data-sec]");
    });
    await ucGenislik(mudur, `${LISTE}?kategori=Bath`, "Ürünler listesi (kategori)");
    // Elle yazılan stok kodu (tam eşleşse de) ürünü doğrudan açmaz: liste stok kodunun başıyla süzülür
    await m.sayfa.goto(`${BASE}${LISTE}`, { waitUntil: "networkidle" });
    await m.sayfa.click("[data-urun-ara]");
    await m.sayfa.keyboard.type("MC-010", { delay: 120 });
    await m.sayfa.keyboard.press("Enter");
    await m.sayfa.waitForURL(/\?q=MC-010/, { timeout: 15_000 }).catch(() => {});
    await m.sayfa.waitForSelector("[data-liste-toplam]", { timeout: 15_000 }).catch(() => {});
    denetle(/\?q=MC-010/.test(m.sayfa.url()) && (await ozellik(m.sayfa, "[data-liste-toplam]", "data-liste-toplam")) === "1", `elle yazılan stok kodu listeyi süzer, ürünü açmaz (${m.sayfa.url().replace(BASE, "")})`);
    await m.sayfa.goto(`${BASE}${LISTE}?q=MC-01`, { waitUntil: "networkidle" });
    denetle((await ozellik(m.sayfa, "[data-liste-toplam]", "data-liste-toplam")) === "10", "stok kodunun başı: MC-01 on ürün");

    // 4. Toplu %10 indirim: önizleme, uygula; geçmişte eski → yeni
    console.log("4. Toplu indirim");
    // Telefonda (320 px, dokunmatik) pencere ve önizleme; uygulama bilgisayardan
    const tp = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, BRANCH_COOKIE, mudur, TELEFON(320, 640));
    await tp.sayfa.goto(`${BASE}${LISTE}?q=DC-200`, { waitUntil: "networkidle" });
    await tp.sayfa.click("[data-toplu-ac='suzgec']");
    await tp.sayfa.waitForSelector("dialog[open] [data-toplu-islem]");
    await tp.sayfa.fill("[data-toplu-deger]", "10");
    await tp.sayfa.click("[data-toplu-onizle]");
    await tp.sayfa.waitForSelector("[data-toplu-onizleme]", { timeout: 15_000 });
    await duzen(tp.sayfa, "Toplu işlem penceresi (önizleme) 320 px");
    await ingilizce(tp.sayfa, "Toplu işlem penceresi (telefon)");
    await ekran(tp.sayfa, "toplu-onizleme-320");
    await tp.baglam.close();
    await m.sayfa.goto(`${BASE}${LISTE}?q=DC-200`, { waitUntil: "networkidle" });
    denetle((await ozellik(m.sayfa, "[data-liste-toplam]", "data-liste-toplam")) === "3", "grup koduyla üç çeşit");
    await m.sayfa.click("[data-toplu-ac='suzgec']");
    await m.sayfa.waitForSelector("dialog[open] [data-toplu-islem]");
    await m.sayfa.selectOption("[data-toplu-tur]", "indirim");
    await m.sayfa.fill("[data-toplu-deger]", "10");
    await m.sayfa.click("[data-toplu-onizle]");
    await m.sayfa.waitForSelector("[data-toplu-onizleme]", { timeout: 15_000 });
    denetle((await ozellik(m.sayfa, "[data-toplu-onizleme]", "data-toplu-onizleme")) === "3", "önizleme: üç ürün değişecek");
    const onizlemeMetni = await metinOf(m.sayfa, "[data-toplu-onizleme]");
    denetle(/4,990/.test(onizlemeMetni) && /4,491/.test(onizlemeMetni), `önizlemede eski → yeni ("${onizlemeMetni.replace(/\s+/g, " ").slice(0, 160)}")`);
    await duzen(m.sayfa, "Toplu işlem penceresi 1280 px", false);
    await ingilizce(m.sayfa, "Toplu işlem penceresi");
    await ekran(m.sayfa, "toplu-onizleme-1280");
    await m.sayfa.click("[data-toplu-uygula]");
    await m.sayfa.waitForSelector("[data-toplu-sonuc]", { timeout: 20_000 });
    denetle((await ozellik(m.sayfa, "[data-toplu-sonuc]", "data-toplu-sonuc")) === "3", "uygulandı: üç ürün");
    const b1 = await urunOku(bej);
    denetle(b1.fiyat === 4_491_00 && b1.liste_fiyati === 4_990_00, `indirim: fiyat 4.491, liste 4.990 korundu (${b1.fiyat}, ${b1.liste_fiyati})`);
    await m.sayfa.goto(`${BASE}${LISTE}/${bej}`, { waitUntil: "networkidle" });
    const gecmis = await metinOf(m.sayfa, "[data-gecmis-satiri='fiyat'] [data-gecmis-ayrinti]");
    denetle(/4,990\s*KES → 4,491\s*KES/.test(gecmis.replace(/ /g, " ")), `geçmişte fiyat eski → yeni ("${gecmis}")`);
    const ustFiyat = await m.sayfa.evaluate(() => document.querySelector("[data-urun-ozeti] [data-liste-fiyati]")?.getAttribute("data-liste-fiyati"));
    denetle(ustFiyat === "499000", "ürün özetinde liste fiyatı (üstü çizili) görünür");

    // 4b. Az kalan eşiği: formdan ve toplu; yalnız eşik değişince ürünün sürümü aynı kalır
    console.log("4b. Az kalan eşiği");
    const esikOnce = await urunOku(bej);
    denetle((await ozellik(m.sayfa, "[data-alan='azEsigi']", "placeholder")) === "3", "formda eşik boş, örneği mağazanın eşiği (3)");
    await m.sayfa.fill("[data-alan='azEsigi']", "8");
    await m.sayfa.click("[data-urun-kaydet]");
    await bekle(async () => (await urunOku(bej)).az_esigi === 8, 15_000, "eşik kaydedildi");
    denetle((await urunOku(bej)).rev === esikOnce.rev, "yalnız eşik değişti: ürünün sürümü aynı");
    await m.sayfa.goto(`${BASE}${LISTE}?q=DC-200`, { waitUntil: "networkidle" });
    await m.sayfa.click("[data-toplu-ac='suzgec']");
    await m.sayfa.waitForSelector("dialog[open] [data-toplu-islem]");
    await m.sayfa.selectOption("[data-toplu-tur]", "az_esigi");
    await m.sayfa.fill("[data-toplu-deger]", "10");
    await m.sayfa.click("[data-toplu-onizle]");
    await m.sayfa.waitForSelector("[data-toplu-onizleme='3']", { timeout: 15_000 });
    await ingilizce(m.sayfa, "Toplu az kalan eşiği");
    await ekran(m.sayfa, "toplu-az-kalan-1280");
    await m.sayfa.click("[data-toplu-uygula]");
    await m.sayfa.waitForSelector("[data-toplu-sonuc='3']", { timeout: 20_000 });
    denetle((await urunOku(bej)).az_esigi === 10 && (await urunOku(bej)).rev === esikOnce.rev, "toplu eşik üç üründe, sürüm aynı");

    // 5. Arşiv: onay penceresi; açık listeden düşer, arşiv süzgecinde görünür
    console.log("5. Arşiv");
    const beyaz = urun.get(barkodOf(3))!;
    // Müdürün telefonundan (320 px, dokunmatik): pencere de 44 px kuralıyla
    const mt = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, BRANCH_COOKIE, mudur, TELEFON(320, 640));
    await mt.sayfa.goto(`${BASE}${LISTE}/${beyaz}`, { waitUntil: "networkidle" });
    await mt.sayfa.click("main [data-arsiv-dugmesi]");
    await mt.sayfa.waitForSelector("dialog[open] [data-arsiv-onay]");
    await duzen(mt.sayfa, "Arşiv penceresi 320 px");
    await ingilizce(mt.sayfa, "Arşiv penceresi");
    await ekran(mt.sayfa, "arsiv-penceresi-320");
    await mt.sayfa.click("dialog[open] [data-arsiv-onay]");
    await bekle(async () => !!(await urunOku(beyaz)).arsivlendi_at, 15_000, "arşivlendi");
    await m.sayfa.goto(`${BASE}${LISTE}?q=DC-200`, { waitUntil: "networkidle" });
    denetle(!(await varMi(m.sayfa, `[data-urun-satiri="${beyaz}"]`)), "arşivlenen açık listeden düştü");
    await m.sayfa.goto(`${BASE}${LISTE}?q=DC-200&durum=arsiv`, { waitUntil: "networkidle" });
    denetle(await varMi(m.sayfa, `[data-urun-satiri="${beyaz}"][data-arsiv="1"]`), "arşiv süzgecinde görünür, rozetle");

    // 6. Personel Ürün bul (320 px); stok kasanın imzalı ucuyla
    console.log("6. Ürün bul (personel, 320 px)");
    const an = new Date(Date.now() - 5 * 60_000);
    const oz = await kasa("/api/panel/pos/stok/ozet", { v: 1, sube: SUBE, kasa: KASA, anahtar: `e2e-ozet-${randomUUID().slice(0, 8)}`, egitim: false, an: an.toISOString(), neden: "gun_sonu", gun: "2026-12-11", bakiyeler: [[bej, 7], [gri, 3]] });
    denetle(oz.durum === 200, `kasanın stok özeti imzalı uçla (${oz.durum})`);
    const p = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, BRANCH_COOKIE, personel, TELEFON(320, 640));
    await p.sayfa.goto(`${BASE}${BUL}`, { waitUntil: "networkidle" });
    await p.sayfa.waitForSelector("[data-urun-bul]");
    await bekle(async () => (await p.sayfa.evaluate(() => document.activeElement?.id)) === "urun-bul-kutu", 5_000, "kutu odakta").catch(() => {});
    denetle((await p.sayfa.evaluate(() => document.activeElement?.id)) === "urun-bul-kutu", "okutma kutusu açılışta odakta");
    await okuyucu(p.sayfa, barkodOf(2));
    await p.sayfa.waitForSelector(`[data-urun-karti="${gri}"]`, { timeout: 15_000 });
    const kart = await metinOf(p.sayfa, `[data-urun-karti="${gri}"]`);
    denetle(/Grey/.test(kart) && (await varMi(p.sayfa, `[data-urun-karti="${gri}"] [data-fiyat]`)), "kart: ad, nitelik, fiyat");
    denetle((await ozellik(p.sayfa, `[data-urun-karti="${gri}"] [data-stok]`, "data-miktar")) === "3", `son bilinen stok 3 ("${(await metinOf(p.sayfa, `[data-urun-karti="${gri}"] [data-stok]`)).trim()}")`);
    denetle(/Reported by the till/i.test(kart), "stoğun yanında kasanın bildirdiği an");
    const cesitler = await p.sayfa.evaluate(() => [...document.querySelectorAll("[data-cesit]")].map((x) => x.getAttribute("data-cesit")));
    denetle(cesitler.length === 2 && cesitler.includes(String(bej)), `çeşitler fiyat ve stokla (${JSON.stringify(cesitler)})`);
    denetle(!(await varMi(p.sayfa, "[data-duzenle]")), "personel düzenleyemez (düzenle yok)");
    denetle(!/alisMaliyeti|210000|2,100/.test(await p.sayfa.content()), "Ürün bul'da maliyet yok");
    await ucGenislik(personel, BUL, "Ürün bul kartı (personel)", async (s) => {
      await s.waitForSelector("#urun-bul-kutu");
      await s.click("#urun-bul-kutu");
      await okuyucu(s, barkodOf(2));
      await s.waitForSelector("[data-urun-karti]", { timeout: 15_000 });
    });
    // Stok özeti: kasanın özeti (7 ve 3 adet) ürünlerin eşiğiyle (10) az kalan; mağazanın eşiği kutudan
    const azSayisi = () => m.sayfa.evaluate(() => document.querySelectorAll("[data-satir-esigi]").length);
    await m.sayfa.goto(`${BASE}/panel/magaza/stok?durum=az`, { waitUntil: "networkidle" });
    denetle((await azSayisi()) === 2, "Az kalan: iki ürün de kendi eşiğiyle");
    await sql`update perakende_urunler set az_esigi = null where id in (${bej}, ${gri})`;
    await m.sayfa.goto(`${BASE}/panel/magaza/stok?durum=az`, { waitUntil: "networkidle" });
    denetle((await azSayisi()) === 1, "eşikler boşalınca yalnız 3 adet olan (mağazanın eşiği 3)");
    await m.sayfa.fill("[data-az-varsayilan-deger]", "7");
    await m.sayfa.click("[data-az-varsayilan-kaydet]");
    await m.sayfa.waitForSelector("[data-az-varsayilan='7']", { timeout: 15_000 });
    await bekle(async () => (await azSayisi()) === 2, 15_000, "liste yeni eşikle");
    denetle(true, "mağazanın eşiği 7: ikisi de az kalan");
    await ucGenislik(mudur, "/panel/magaza/stok?durum=az", "Stok özeti az kalan (müdür)");
    // Adıyla arama: harf katlanmış, renkle; listeden kart, karttan listeye; okutma listeyi kapatır
    await p.sayfa.fill("#urun-bul-ad", "DUVET grey");
    await p.sayfa.click("[data-adla-dugme]");
    await p.sayfa.waitForSelector("[data-adla-sonuclar='1']", { timeout: 15_000 });
    denetle(await varMi(p.sayfa, `[data-adla-sonuc="${gri}"] [data-miktar='3']`), "adıyla arama: ad ve renkle tek ürün, stoğuyla");
    denetle(!/alisMaliyeti|210000|2,100/.test(await p.sayfa.content()), "ad aramasında maliyet yok");
    await p.sayfa.click(`[data-adla-sonuc="${gri}"]`);
    await p.sayfa.waitForSelector(`[data-urun-karti="${gri}"]`, { timeout: 15_000 });
    await p.sayfa.click("[data-sonuclara-don]");
    denetle((await varMi(p.sayfa, "[data-adla-sonuclar='1']")) && !(await varMi(p.sayfa, "[data-urun-karti]")), "karttan sonuçlara dönülür");
    await p.sayfa.fill("#urun-bul-ad", "yokboyleurun");
    await p.sayfa.keyboard.press("Enter");
    await p.sayfa.waitForSelector("[data-adla-yok]", { timeout: 15_000 });
    denetle(/No product with this name/.test(await metinOf(p.sayfa, "[data-adla-yok]")), "bulunamayan ad söylenir");
    await ucGenislik(personel, BUL, "Ürün bul ad araması (personel)", async (s) => {
      await s.waitForSelector("#urun-bul-ad");
      await s.fill("#urun-bul-ad", "linen");
      await s.click("[data-adla-dugme]");
      await s.waitForSelector("[data-adla-sonuclar]", { timeout: 15_000 });
    });
    // Bilinmeyen barkod: personelde Ürün ekle yok
    await p.sayfa.click("#urun-bul-kutu");
    await okuyucu(p.sayfa, "6299999999994");
    await p.sayfa.waitForSelector("[data-bulunamadi]", { timeout: 15_000 });
    denetle(/This barcode isn't in the catalogue|not in the catalogue/i.test(await metinOf(p.sayfa, "[data-bulunamadi]")) && !(await varMi(p.sayfa, "[data-urun-ekle]")), "bilinmeyen barkod: kataloğda yok; personelde Ürün ekle yok");
    // Arşivdeki ürün
    await p.sayfa.click("#urun-bul-kutu");
    await okuyucu(p.sayfa, barkodOf(3));
    await p.sayfa.waitForSelector(`[data-urun-karti="${beyaz}"]`, { timeout: 15_000 });
    denetle(await varMi(p.sayfa, `[data-urun-karti="${beyaz}"] [data-arsivde]`), "arşivdeki ürün \"Arşivde\" der");
    const son = await p.sayfa.evaluate(() => document.querySelectorAll("[data-son-okutulan]").length);
    denetle(son === 2, `son okutulanlar oturumda (${son})`);
    await p.sayfa.reload({ waitUntil: "networkidle" });
    await bekle(async () => (await p.sayfa.evaluate(() => document.querySelectorAll("[data-son-okutulan]").length)) === 2, 5_000, "son okutulanlar yenilemede").catch(() => {});
    denetle((await p.sayfa.evaluate(() => document.querySelectorAll("[data-son-okutulan]").length)) === 2, "son okutulanlar sayfa yenilenince kalır (oturum)");
    // Müdürde bilinmeyen barkod: Ürün ekle barkodla
    await m.sayfa.goto(`${BASE}${BUL}`, { waitUntil: "networkidle" });
    await m.sayfa.click("#urun-bul-kutu");
    await okuyucu(m.sayfa, "6299999999994");
    await m.sayfa.waitForSelector("[data-urun-ekle]", { timeout: 15_000 });
    denetle(/\/panel\/magaza\/urunler\/yeni\?barkod=6299999999994$/.test((await ozellik(m.sayfa, "[data-urun-ekle]", "href")) ?? ""), "müdürde Ürün ekle barkodu getirir");
    await m.sayfa.click("[data-urun-ekle]");
    await m.sayfa.waitForURL(/\/urunler\/yeni\?barkod=/, { timeout: 15_000 });
    await m.sayfa.waitForSelector("[data-alan='barkod']");
    denetle((await m.sayfa.evaluate(() => (document.querySelector("[data-alan='barkod']") as HTMLInputElement).value)) === "6299999999994", "yeni ürün formunda barkod dolu");

    // 7. Açık tam sayım: personel "stok gizli", müdür adet
    console.log("7. Kör sayım");
    const sb = await import("../src/server/perakende/stok-belgesi");
    const sayim = await sb.belgeAc({ id: mudur.id, name: mudur.name, role: "manager", branchId: SUBE }, SUBE, { tur: "sayim", kapsam: "tam" }, db);
    try {
      await p.sayfa.click("#urun-bul-kutu");
      await okuyucu(p.sayfa, barkodOf(2));
      await p.sayfa.waitForSelector(`[data-urun-karti="${gri}"] [data-stok='gizli']`, { timeout: 15_000 }).catch(() => {});
      const gizli = await metinOf(p.sayfa, `[data-urun-karti="${gri}"] [data-stok]`);
      denetle((await varMi(p.sayfa, `[data-urun-karti="${gri}"] [data-stok='gizli']`)) && /Count in progress: stock hidden/i.test(gizli), `personel: sayım sürüyor, stok gizli ("${gizli.trim()}")`);
      denetle(!(await varMi(p.sayfa, "[data-miktar]")), "personelin ekranında hiçbir adet yok (çeşitler dahil)");
      await m.sayfa.goto(`${BASE}${BUL}`, { waitUntil: "networkidle" });
      await m.sayfa.click("#urun-bul-kutu");
      await okuyucu(m.sayfa, barkodOf(2));
      await m.sayfa.waitForSelector(`[data-urun-karti="${gri}"] [data-stok]`, { timeout: 15_000 });
      denetle((await ozellik(m.sayfa, `[data-urun-karti="${gri}"] [data-stok]`, "data-miktar")) === "3", "müdür sayım sürerken adedi görür");
      await m.sayfa.goto(`${BASE}${LISTE}?q=DC-200`, { waitUntil: "networkidle" });
      denetle(await varMi(m.sayfa, `[data-urun-satiri="${gri}"] [data-miktar='3']`), "Ürünler listesinde de müdür adedi görür");
    } finally {
      await sb.belgeyiIptalEt({ id: mudur.id, name: mudur.name, role: "manager", branchId: SUBE }, sayim.id, "E2E deneme sayımı", db);
    }
    // Kategori sayımı (Bath): bölümün dışındaki nevresim görünür; sayıma okutulunca (kapsam dışı okutma) o da gizlenir
    const bolum = await sb.belgeAc({ id: mudur.id, name: mudur.name, role: "manager", branchId: SUBE }, SUBE, { tur: "sayim", kapsam: "bolum", kategoriler: ["Bath"] }, db);
    try {
      const pKisi = { id: personel.id, name: personel.name, role: "staff" as const, branchId: SUBE };
      await p.sayfa.goto(`${BASE}${BUL}`, { waitUntil: "networkidle" });
      await p.sayfa.click("#urun-bul-kutu");
      await okuyucu(p.sayfa, barkodOf(2));
      await p.sayfa.waitForSelector(`[data-urun-karti="${gri}"] [data-stok]`, { timeout: 15_000 });
      denetle((await ozellik(p.sayfa, `[data-urun-karti="${gri}"] [data-stok]`, "data-miktar")) === "3", "kategori sayımında kategorilerin dışındaki ürünün adedi görünür");
      const zaman = new Date().toISOString();
      await sb.okutmalariYaz(pKisi, bolum.id, { cihaz: "telefon-e2e-otieno", cihazAdi: "Zebra", gonderim: zaman, olaylar: [{ id: randomUUID(), barkod: barkodOf(2), adet: 1, zaman }] }, db);
      await p.sayfa.goto(`${BASE}${BUL}`, { waitUntil: "networkidle" });
      await p.sayfa.click("#urun-bul-kutu");
      await okuyucu(p.sayfa, barkodOf(2));
      await p.sayfa.waitForSelector(`[data-urun-karti="${gri}"] [data-stok='gizli']`, { timeout: 15_000 }).catch(() => {});
      denetle((await ozellik(p.sayfa, `[data-urun-karti="${gri}"] [data-stok]`, "data-stok")) === "gizli", "kategori sayımına okutulan kapsam dışı ürünün adedi personele gizli");
      denetle(await varMi(p.sayfa, `[data-cesit="${bej}"] [data-miktar='7']`), "okutulmayan çeşidin adedi görünür kalır");
    } finally {
      await sb.belgeyiIptalEt({ id: mudur.id, name: mudur.name, role: "manager", branchId: SUBE }, bolum.id, "E2E deneme sayımı", db);
    }

    // 7b. Son bilinen yer (uygulanan sayımın raf notu) ve deneme stoğu: uzun adlar, iki dil, açık ve koyu, kör sayım
    console.log("7b. Son bilinen yer ve deneme stoğu");
    const RAF = `SHELF${"7".repeat(35)}`;
    const DEPO = `Back stockroom ${"W".repeat(45)}`;
    const mKisi = { id: mudur.id, name: mudur.name, role: "manager" as const, branchId: SUBE };
    const { bakilmisOnay } = await import("../tests/helpers/bakilmis-onay");
    const depoKatmani = await import("../src/server/perakende/ic-depo");
    await sql`UPDATE branches SET features = array_append(features, 'icdepo') WHERE id = ${SUBE}`;
    await sql`INSERT INTO integration_state (key, value) VALUES (${`pos_kasa_stok:${SUBE}`}, ${sql.json({ seviye: 3, at: new Date().toISOString() })}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
    const depo = (await depoKatmani.depoKaydet(mKisi, SUBE, { ad: DEPO }, db)).id;
    /** Sayımı açar, raf notlarıyla okutur, onaylar ve kasada uygulanmış yapar */
    const sayVeUygula = async (yer: number | null, l: [number, string][]) => {
      const { id } = await sb.belgeAc(mKisi, SUBE, { tur: "sayim", kapsam: "tam", depo: yer }, db);
      for (const [urunId, bolum] of l) {
        const zaman = new Date().toISOString();
        await sb.okutmalariYaz(mKisi, id, { cihaz: "telefon-e2e-wanjiru", cihazAdi: "Zebra", gonderim: zaman, olaylar: [{ id: randomUUID(), urunId, adet: 1, zaman, bolum }] }, db);
      }
      const urunler = [...new Set(l.map(([u]) => u))];
      const { surum } = await sb.sayimiBitir(mKisi, id, db);
      await sb.kasaSonucuYaz(SUBE, { belge: id, surum, kasa: KASA, egitim: true, satirlar: urunler.map((u) => [u, 0, l.filter(([x]) => x === u).length, 0]), sayilmayanlar: [], kasadaYok: [], disarida: 0 }, db);
      await sb.sayimiOnayla(mKisi, id, await bakilmisOnay(sb, mKisi, id, "degistirme", db), db);
      const [son] = await sql<{ surum: number }[]>`SELECT surum FROM magaza_stok_belgeleri WHERE id = ${id}`;
      const uygulanan = urunler.map((u): [number, number] => [u, l.filter(([x]) => x === u).length]);
      await sb.kasaUygulandiYaz(SUBE, { belge: id, surum: son.surum, kasa: KASA, egitim: true, an: new Date(), uygulanan, uygulanmayan: [], bakiyeler: [], depoBakiyeleri: yer === null ? [] : uygulanan.map(([u, n]): [number, number, number] => [yer, u, n]), anahtar: randomUUID() }, db);
    };
    await sayVeUygula(null, [[gri, RAF], [gri, "R2"], [gri, "R10"], [gri, "R3"], [bej, "Shelf 3"]]);
    await sayVeUygula(depo, [[gri, "R4"], [gri, "R1"], [bej, "R4"]]);
    // Mağaza denemede: gerçek özet yok, kasanın deneme özeti depo dağılımıyla
    await sql`DELETE FROM magaza_stok_ozetleri WHERE branch_id = ${SUBE}`;
    const deneme = await kasa("/api/panel/pos/stok/ozet", { v: 3, sube: SUBE, kasa: KASA, anahtar: `e2e-ozet-${randomUUID().slice(0, 8)}`, egitim: true, an: new Date(Date.now() - 60_000).toISOString(), neden: "gun_sonu", gun: "2026-12-11", bakiyeler: [[bej, 7], [gri, 30]], depoBakiyeleri: [[depo, gri, 12]] });
    denetle(deneme.durum === 200, `kasanın deneme özeti imzalı uçla (${deneme.durum})`);
    const karti = async (s: Sayfa) => {
      await s.goto(`${BASE}${BUL}`, { waitUntil: "networkidle" });
      await s.waitForSelector("#urun-bul-kutu");
      await s.click("#urun-bul-kutu");
      await okuyucu(s, barkodOf(2));
      await s.waitForSelector(`[data-urun-karti="${gri}"]`, { timeout: 15_000 });
    };
    const kartta = (x: string) => `[data-urun-karti="${gri}"] ${x}`;
    const yerSatirlari = (s: Sayfa) => metinlerOf(s, kartta("[data-son-yer] [data-yer]"));
    const GORUNUMLER = [
      { ad: "320", dil: "en", o: TELEFON(320, 640) },
      { ad: "360", dil: "en", o: TELEFON(360, 640) },
      { ad: "360 koyu", dil: "en", o: { ...TELEFON(360, 640), colorScheme: "dark" } },
      { ad: "360 Türkçe", dil: "tr", o: TELEFON(360, 640) },
      { ad: "360 Türkçe koyu", dil: "tr", o: { ...TELEFON(360, 640), colorScheme: "dark" } },
      { ad: "1280", dil: "en", o: BILGISAYAR },
    ] as const;
    for (const g of GORUNUMLER) {
      await sql`UPDATE branches SET locale = ${g.dil} WHERE id = ${SUBE}`;
      const x = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, BRANCH_COOKIE, personel, g.o);
      await karti(x.sayfa);
      const tr = g.dil === "tr";
      denetle((await ozellik(x.sayfa, kartta("[data-stok]"), "data-miktar")) === "30" && (await metinlerOf(x.sayfa, kartta("[data-deneme]")))[0] === (tr ? "Deneme stoğu" : "Training stock"), `${g.ad}: deneme stoğu etiketiyle`);
      const stok = (await metinlerOf(x.sayfa, kartta("[data-stok]")))[0] ?? "";
      denetle(stok.includes(`${tr ? "Mağaza" : "Shop floor"} 18`) && stok.includes(`${DEPO} 12`), `${g.ad}: mağazada ve depoda kaç adet ("${stok.slice(0, 160)}")`);
      const yer = await yerSatirlari(x.sayfa);
      denetle(yer.length === 2 && yer[0].startsWith("R2, R3, R10 +1") && yer[1].startsWith(`${DEPO}: R1, R4`), `${g.ad}: son bilinen yer (${JSON.stringify(yer)})`);
      const cesit = (await metinlerOf(x.sayfa, `[data-cesit="${bej}"] [data-son-yer]`))[0] ?? "";
      denetle(cesit.includes("Shelf 3") && cesit.includes(`${DEPO}: R4`), `${g.ad}: çeşidin yeri tek satırda`);
      denetle((await metinlerOf(x.sayfa, `[data-cesit="${bej}"] [data-deneme]`)).length === 1, `${g.ad}: çeşidin adedi de deneme etiketiyle`);
      await duzen(x.sayfa, `Ürün bul yeri ${g.ad}`, g.o !== BILGISAYAR);
      if (g.ad === "320") await ingilizce(x.sayfa, "Ürün bul yeri");
      await ekran(x.sayfa, `urun-bul-yeri-${g.ad.replace("ü", "u").replace("ç", "c").replaceAll(" ", "-").toLowerCase()}`);
      await x.baglam.close();
    }
    // 40 harflik raf tek başına: satır kırılır, ekran taşmaz
    await sql`UPDATE branches SET locale = 'en' WHERE id = ${SUBE}`;
    await sayVeUygula(null, [[gri, RAF]]);
    const uzun = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, BRANCH_COOKIE, personel, TELEFON(320, 640));
    await karti(uzun.sayfa);
    denetle((await yerSatirlari(uzun.sayfa))[0]?.startsWith(RAF), "yeni sayım o yerin rafını değiştirir, 40 harflik ad tam yazar");
    await duzen(uzun.sayfa, "Ürün bul uzun raf 320");
    await ekran(uzun.sayfa, "urun-bul-uzun-raf-320");
    // Açık tam sayım: personelde adet yok, yer var; müdür ikisini de görür. Sayım ekranında Raf notu'nun ipucu
    const acik = await sb.belgeAc(mKisi, SUBE, { tur: "sayim", kapsam: "tam" }, db);
    try {
      await karti(uzun.sayfa);
      denetle((await varMi(uzun.sayfa, kartta("[data-stok='gizli']"))) && !(await varMi(uzun.sayfa, "[data-miktar]")) && !(await varMi(uzun.sayfa, "[data-deneme]")), "sayım sürerken personel: stok gizli, hiçbir adet yok");
      denetle((await yerSatirlari(uzun.sayfa)).length === 2, "sayım sürerken personel: son bilinen yer görünür");
      await ekran(uzun.sayfa, "urun-bul-kor-sayim-personel-320");
      const mu = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, BRANCH_COOKIE, mudur, TELEFON(360, 640));
      await karti(mu.sayfa);
      denetle((await ozellik(mu.sayfa, kartta("[data-stok]"), "data-miktar")) === "30" && (await yerSatirlari(mu.sayfa)).length === 2, "sayım sürerken müdür: adet ve yer");
      await ekran(mu.sayfa, "urun-bul-kor-sayim-mudur-360");
      await mu.baglam.close();
      await uzun.sayfa.goto(`${BASE}/panel/magaza/sayim/${acik.id}`, { waitUntil: "networkidle" });
      await uzun.sayfa.waitForSelector("[data-bolum-ipucu]", { timeout: 30_000 });
      denetle((await ozellik(uzun.sayfa, "[data-bolum]", "aria-describedby")) === (await ozellik(uzun.sayfa, "[data-bolum-ipucu]", "id")), `Raf notu'nun ipucu kutuya bağlı ("${await metinOf(uzun.sayfa, "[data-bolum-ipucu]")}")`);
      await duzen(uzun.sayfa, "Sayım ekranı ipucuyla 320");
      const [kutu, ipucu, geri] = await uzun.sayfa.evaluate(() => {
        const p = document.querySelector("[data-bolum-ipucu]");
        return [document.querySelector("[data-bolum]"), p, p?.parentElement?.querySelector(":scope > button")].map((x) => x?.getBoundingClientRect().top ?? -1);
      });
      denetle(kutu < ipucu && ipucu < geri, "ipucu kutunun ve raf düğmelerinin altında, geri alma düğmesinden önce");
      await ekran(uzun.sayfa, "sayim-raf-ipucu-320");
    } finally {
      await sb.belgeyiIptalEt(mKisi, acik.id, "E2E deneme sayımı", db);
      await uzun.baglam.close();
    }

    // 7c. Yerin yazılması: düzeltme, toplu değiştirme, notların taşınması, sayımın raf düğmeleri
    console.log("7c. Yerin yazılması ve raf notları");
    const YAZIM_GORUNUMLERI = (["en", "tr"] as const).flatMap((dil) => [
      { ad: `360 ${dil}`, dil, o: TELEFON(360, 640), dokunmatik: true },
      { ad: `768 ${dil}`, dil, o: TELEFON(768, 1024), dokunmatik: true },
      { ad: `1280 ${dil}`, dil, o: BILGISAYAR, dokunmatik: false },
    ]);
    /** Aynı pencere bütün genişliklerde ve iki dilde: düzen, dil ve görüntü; hiçbir şey yazılmaz */
    const gorunumlerde = async (k: Kisi, ad: string, hazir: (s: Sayfa) => Promise<void>) => {
      for (const g of YAZIM_GORUNUMLERI) {
        await sql`UPDATE branches SET locale = ${g.dil} WHERE id = ${SUBE}`;
        const x = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, BRANCH_COOKIE, k, g.o);
        await hazir(x.sayfa);
        await duzen(x.sayfa, `${ad} ${g.ad}`, g.dokunmatik);
        await ekran(x.sayfa, `${ad.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/[^A-Za-z0-9]+/g, "-").toLowerCase()}-${g.ad.replace(" ", "-")}`);
        if (g.ad === "360 en") await ingilizce(x.sayfa, ad);
        await x.baglam.close();
      }
      await sql`UPDATE branches SET locale = 'en' WHERE id = ${SUBE}`;
    };
    /** Sayım verisinin özeti: yer yazılınca değişmemeli */
    const sayimVerisi = async () =>
      (await sql<{ o: string; b: string; s: string }[]>`
        SELECT (SELECT md5(string_agg(o::text, '|' ORDER BY o.id)) FROM magaza_stok_okutmalari o JOIN magaza_stok_belgeleri b ON b.id = o.belge_id WHERE b.branch_id = ${SUBE}) o,
          (SELECT md5(string_agg(b::text, '|' ORDER BY b.id)) FROM magaza_stok_belgeleri b WHERE b.branch_id = ${SUBE}) b,
          (SELECT md5(string_agg(s::text, '|' ORDER BY s.belge_id, s.urun_id)) FROM magaza_stok_belge_satirlari s JOIN magaza_stok_belgeleri b ON b.id = s.belge_id WHERE b.branch_id = ${SUBE}) s`)[0];
    const kutular = (s: Sayfa, secici: string) => s.evaluate((q) => [...document.querySelectorAll<HTMLInputElement>(q)].map((x) => x.value), secici);
    const depoDuzelt = kartta(`[data-yer-duzelt='${depo}']`);
    const ozetler = await sql`SELECT * FROM magaza_stok_ozetleri WHERE branch_id = ${SUBE}`;
    let yastiklar: number[] = [];
    const yeniBelgeler: number[] = [];
    try {
      // Düzeltme: depodaki iki raftan biri
      const d = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, BRANCH_COOKIE, personel, TELEFON(360, 640));
      await karti(d.sayfa);
      const once = await sayimVerisi();
      await d.sayfa.click(depoDuzelt);
      await d.sayfa.waitForSelector("[data-yer-penceresi]");
      denetle(JSON.stringify(await kutular(d.sayfa, "[data-yer-raf]")) === '["R1","R4"]', "pencerede deponun iki rafı dolu gelir");
      await d.sayfa.click("[data-yer-raf='1']");
      await okuyucu(d.sayfa, barkodOf(1));
      await new Promise((r) => setTimeout(r, 1_000));
      denetle(JSON.stringify(await kutular(d.sayfa, "[data-yer-raf]")) === '["R1","R4"]' && (await varMi(d.sayfa, "[data-yer-penceresi]")) && (await varMi(d.sayfa, `[data-urun-karti="${gri}"]`)), "pencere açıkken okutulan kutuya yazılmaz, başka ürün açılmaz, kaydetmez");
      await d.sayfa.fill("[data-yer-raf='1']", "R5");
      await d.sayfa.click("[data-yer-kaydet]");
      await bekle(async () => (await yerSatirlari(d.sayfa))[1]?.startsWith(`${DEPO}: R1, R5`) === true, 15_000, "düzeltilen raf kartta görünmedi");
      denetle((await yerSatirlari(d.sayfa))[0]?.startsWith(RAF), "yalnız o yerin rafı değişti");
      denetle(JSON.stringify(await sayimVerisi()) === JSON.stringify(once), "düzeltme sayım verisine dokunmadı");
      await ekran(d.sayfa, "urun-yeri-duzeltildi-360");
      await d.baglam.close();
      await gorunumlerde(personel, "Ürünün yeri", async (s) => {
        await karti(s);
        await s.click(depoDuzelt);
        await s.waitForSelector("[data-yer-penceresi]");
      });

      // 80 ürün: sayımda R1 yazıldı, doğrusu R2; sonra depoya aktarıldı
      yastiklar = (
        await sql<{ id: number }[]>`INSERT INTO perakende_urunler ${sql(
          Array.from({ length: 80 }, (_, i) => ({ branch_id: SUBE, ad: `Cushion Cover ${i + 1}`, barkod: barkodOf(i + 500), sku: null, grup_kodu: null, nitelikler: sql.json([{ name: "Colour", value: i % 2 ? "Beige" : "Sand" }, { name: "Size", value: "45x45" }]), kategori_yolu: "Living > Cushions", satis_birimi: "adet", fiyat: 990_00, alis_maliyeti: 300_00 })),
        )} RETURNING id`
      ).map((x) => x.id);
      const sonBelge = async () => (await sql<{ id: number }[]>`SELECT max(id) id FROM magaza_stok_belgeleri WHERE branch_id = ${SUBE}`)[0].id;
      await sayVeUygula(null, yastiklar.map((u): [number, string] => [u, "R1"]));
      const sayimId = await sonBelge();
      yeniBelgeler.push(sayimId);
      const mal = new Date().toISOString();
      const { id: transferId } = await sb.belgeAc(mKisi, SUBE, { tur: "transfer", depo: null, hedefDepo: depo }, db);
      yeniBelgeler.push(transferId);
      await sb.okutmalariYaz(mKisi, transferId, { cihaz: "telefon-e2e-wanjiru", cihazAdi: "Zebra", gonderim: mal, olaylar: yastiklar.map((urunId) => ({ id: randomUUID(), urunId, adet: 1, zaman: mal, bolum: null })) }, db);
      const { surum: transferSurumu } = await sb.belgeyiTamamla(mKisi, transferId, db);
      await sb.kasaUygulandiYaz(SUBE, { belge: transferId, surum: transferSurumu, kasa: KASA, egitim: true, an: new Date(), uygulanan: [], uygulanmayan: [], depoBakiyeleri: [], anahtar: randomUUID() }, db);
      // Son iki üründen mağazada birer adet kaldı
      await sql`UPDATE magaza_stok_ozetleri SET bakiyeler = ${sql.json(yastiklar.map((u, i) => [u, i >= 78 ? 2 : 1]))}, depo_bakiyeleri = ${sql.json(yastiklar.map((u) => [depo, u, 1]))} WHERE branch_id = ${SUBE} AND egitim`;
      const veri = await sayimVerisi();
      const SAYIM = `${BASE}/panel/magaza/sayim/${sayimId}`;
      const degistirAc = async (s: Sayfa) => {
        await s.goto(SAYIM, { waitUntil: "networkidle" });
        await s.click("[data-raf-notunu-degistir]");
        await s.waitForSelector("[data-raf-notu-eski]", { timeout: 15_000 });
        await s.selectOption("[data-raf-notu-eski]", "R1");
        await s.waitForSelector("[data-raf-notlari='80']");
      };
      await gorunumlerde(mudur, "Yanlış raf notu", degistirAc);
      const w = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, BRANCH_COOKIE, mudur, TELEFON(360, 640));
      await degistirAc(w.sayfa);
      denetle((await ozellik(w.sayfa, "[data-secili]", "data-secili")) === "80", "80 ürünün hepsi işaretli gelir");
      await w.sayfa.click("[data-raf-notu-yeni]");
      await okuyucu(w.sayfa, barkodOf(1));
      denetle((await kutular(w.sayfa, "[data-raf-notu-yeni]"))[0] === "", "okutulan barkod raf kutusuna yazılmaz");
      await w.sayfa.fill("[data-raf-notu-yeni]", "R2");
      await w.sayfa.click("[data-raf-notu-onay]");
      await w.sayfa.waitForSelector("[data-raf-notu-bilgisi]", { timeout: 20_000 });
      denetle(/80 products/.test(await metinOf(w.sayfa, "[data-raf-notu-bilgisi]")), "yanlış raf 80 üründe değişti");

      const TRANSFER = `${BASE}/panel/magaza/depo-transferi/${transferId}`;
      const tasiAc = async (s: Sayfa) => {
        await s.goto(TRANSFER, { waitUntil: "networkidle" });
        await s.click("[data-raf-notlarini-tasi='80']");
        await s.waitForSelector("[data-raf-notlari='80']", { timeout: 15_000 });
      };
      await gorunumlerde(mudur, "Raf notlarını taşıma", tasiAc);
      await w.sayfa.goto(TRANSFER, { waitUntil: "networkidle" });
      denetle(/Move the shelf notes too \(80 products\)/.test(await metinOf(w.sayfa, "[data-raf-notlarini-tasi]")), "uygulanmış transferde düğme ve ürün sayısı");
      await ekran(w.sayfa, "transfer-uygulandi-360-en");
      await tasiAc(w.sayfa);
      denetle((await ozellik(w.sayfa, "[data-secili]", "data-secili")) === "78", "çıktığı yerde stoğu kalan iki ürün işaretsiz");
      denetle(/R2/.test(await metinOf(w.sayfa, "[data-raf-notlari]")) && !/R1\b/.test(await metinOf(w.sayfa, "[data-raf-notlari]")), "listede düzeltilmiş raf");
      await w.sayfa.click("[data-raf-notu-onay]");
      await w.sayfa.waitForSelector("[data-raf-notu-bilgisi]", { timeout: 20_000 });
      await bekle(async () => (await ozellik(w.sayfa, "[data-raf-notlarini-tasi]", "data-raf-notlarini-tasi")) === "2", 15_000, "kalan ürün sayısı yenilenmedi");
      const { rafYerleri } = await import("../src/server/perakende/raf-yeri");
      const yerler = await rafYerleri(db, SUBE, yastiklar);
      denetle(yastiklar.filter((u) => JSON.stringify(yerler.get(u)?.map((x) => [x.depoId, x.raflar])) === JSON.stringify([[depo, ["R2"]]])).length === 78, "78 ürünün rafı depoya geçti");
      denetle(JSON.stringify(await sayimVerisi()) === JSON.stringify(veri), "toplu işler sayım verisine dokunmadı");
      await w.baglam.close();

      // Sayım ekranı: raf düğmeleri ve uzun ara
      const suren = await sb.belgeAc(mKisi, SUBE, { tur: "sayim", kapsam: "tam" }, db);
      yeniBelgeler.push(suren.id);
      const SUREN = `${BASE}/panel/magaza/sayim/${suren.id}`;
      const sonNot = async () => (await sql<{ bolum: string | null }[]>`SELECT bolum FROM magaza_stok_okutmalari WHERE belge_id = ${suren.id} ORDER BY varis_at DESC, zaman DESC LIMIT 1`)[0]?.bolum;
      const okutmaSayisi = async () => Number((await sql<{ n: number }[]>`SELECT count(*)::int n FROM magaza_stok_okutmalari WHERE belge_id = ${suren.id}`)[0].n);
      const e = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, BRANCH_COOKIE, personel, TELEFON(360, 640));
      await e.sayfa.goto(SUREN, { waitUntil: "networkidle" });
      await e.sayfa.waitForSelector("[data-raf-dugmesi]", { timeout: 30_000 });
      denetle((await metinlerOf(e.sayfa, "[data-raf-dugmesi]")).length <= 4, `en çok dört raf düğmesi (${JSON.stringify(await metinlerOf(e.sayfa, "[data-raf-dugmesi]"))})`);
      await e.sayfa.fill("[data-bolum]", "R7");
      await e.sayfa.click("[data-barkod-kutusu]");
      await okuyucu(e.sayfa, barkodOf(1));
      await bekle(async () => (await okutmaSayisi()) === 1, 15_000, "ilk okutma yazılmadı");
      denetle((await sonNot()) === "R7" && (await metinlerOf(e.sayfa, "[data-raf-dugmesi]"))[0] === "R7", "yeni raf okutulunca ilk düğme olur");
      const ikinci = (await metinlerOf(e.sayfa, "[data-raf-dugmesi]"))[1];
      await e.sayfa.click("[data-bolum]");
      await e.sayfa.click("[data-raf-dugmesi]:nth-child(2)");
      await okuyucu(e.sayfa, barkodOf(2));
      await bekle(async () => (await okutmaSayisi()) === 2, 15_000, "düğmeden sonraki okutma yazılmadı");
      denetle((await sonNot()) === ikinci && (await kutular(e.sayfa, "[data-bolum]"))[0] === ikinci, `düğmeye basıp hemen okutunca o rafa yazılır (${ikinci})`);
      await e.sayfa.click("[data-raf-sil]");
      denetle((await kutular(e.sayfa, "[data-bolum]"))[0] === "" && (await e.sayfa.evaluate(() => document.activeElement?.hasAttribute("data-barkod-kutusu") === true)), "silme düğmesi kutuyu boşaltır, odak okutma kutusunda");
      await e.sayfa.fill("[data-bolum]", "R7");
      const saatGeri = (dakika: number) => e.sayfa.evaluate(({ id, an }) => localStorage.setItem(`asilpos.sayim.son-okutma:${id}`, String(an)), { id: suren.id, an: Date.now() - dakika * 60_000 });
      for (const [dakika, kutu] of [[29, "R7"], [31, ""]] as const) {
        await saatGeri(dakika);
        await e.sayfa.reload({ waitUntil: "networkidle" });
        await e.sayfa.waitForSelector("[data-raf-dugmesi]", { timeout: 30_000 });
        const [yazan] = await kutular(e.sayfa, "[data-bolum]");
        const [ilkDugme] = await metinlerOf(e.sayfa, "[data-raf-dugmesi]");
        // Ara kısayken kutu durur, düğmeler son okutmaların sırasında; uzunsa kutunun eski metni ilk düğmedir
        denetle(yazan === kutu && ilkDugme === (kutu ? ikinci : "R7"), `${dakika} dakika sonra kutu "${yazan}", ilk düğme ${ilkDugme}`);
      }
      await duzen(e.sayfa, "Sayım ekranı uzun aradan sonra 360");
      await ekran(e.sayfa, "sayim-uzun-ara-360-en");
      await e.baglam.close();
      await gorunumlerde(personel, "Sayım raf düğmeleri", async (s) => {
        await s.goto(SUREN, { waitUntil: "networkidle" });
        await s.waitForSelector("[data-raf-dugmesi]", { timeout: 30_000 });
        await s.click("[data-raf-dugmesi]");
      });
      await sb.belgeyiIptalEt(mKisi, suren.id, "E2E deneme sayımı", db);
    } finally {
      // Sonraki adımlar 33 üründe sürer
      await sql`UPDATE branches SET locale = 'en' WHERE id = ${SUBE}`;
      if (yastiklar.length) {
        await sql`DELETE FROM magaza_stok_raf_kayitlari WHERE urun_id IN ${sql(yastiklar)}`;
        await sql`DELETE FROM magaza_stok_cihazlari WHERE belge_id IN ${sql(yeniBelgeler)}`;
        await sql`DELETE FROM magaza_stok_belge_satirlari WHERE belge_id IN ${sql(yeniBelgeler)}`;
        await sql`DELETE FROM magaza_stok_okutmalari WHERE belge_id IN ${sql(yeniBelgeler)}`;
        await sql`DELETE FROM magaza_stok_belgeleri WHERE id IN ${sql(yeniBelgeler)}`;
        await sql`DELETE FROM perakende_urunler WHERE id IN ${sql(yastiklar)}`;
        for (const o of ozetler) await sql`UPDATE magaza_stok_ozetleri SET bakiyeler = ${sql.json(o.bakiyeler)}, depo_bakiyeleri = ${sql.json(o.depo_bakiyeleri)} WHERE branch_id = ${SUBE} AND egitim = ${o.egitim}`;
      }
    }

    // 8. Personel Ürünler'i açamaz; menü
    console.log("8. Personel ve menü");
    await p.sayfa.goto(`${BASE}${LISTE}`, { waitUntil: "networkidle" });
    denetle(!p.sayfa.url().includes(LISTE), `personel Ürünler'i açamaz (${p.sayfa.url().replace(BASE, "")})`);
    await p.sayfa.goto(`${BASE}${LISTE}/${bej}`, { waitUntil: "networkidle" });
    denetle(!p.sayfa.url().includes(LISTE), "personel ürün sayfasını da açamaz");
    await p.sayfa.setViewportSize({ width: 1280, height: 900 });
    await p.sayfa.goto(`${BASE}${BUL}`, { waitUntil: "networkidle" });
    const pMenu = await p.sayfa.evaluate(() => [...document.querySelectorAll("nav a[href]")].map((a) => a.getAttribute("href")));
    denetle(pMenu.includes(BUL) && !pMenu.includes(LISTE), "personelin menüsünde Ürün bul var, Ürünler yok");
    const mMenu = await m.sayfa.evaluate(() => [...document.querySelectorAll("nav a[href]")].map((a) => a.getAttribute("href")));
    denetle(mMenu.includes(BUL) && mMenu.includes(LISTE), "müdürün menüsünde Ürünler ve Ürün bul");
    await p.sayfa.setViewportSize({ width: 320, height: 640 });
    await p.sayfa.goto(`${BASE}${BUL}`, { waitUntil: "networkidle" });
    const alt = await p.sayfa.evaluate(() => [...document.querySelectorAll("nav[aria-label] a[href]")].filter((a) => (a as HTMLElement).offsetParent !== null).map((a) => a.getAttribute("href")));
    denetle(alt.includes("/panel/magaza/sayim") && alt.includes(BUL), `telefonun alt menüsünde Sayım ve Ürün bul (${JSON.stringify(alt)})`);

    // 9. Tuzla (kafe)
    console.log("9. Tuzla");
    const tz = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, BRANCH_COOKIE, tuzla, BILGISAYAR, "tuzla");
    for (const yol of [LISTE, BUL, `${LISTE}/yeni`]) {
      await tz.sayfa.goto(`${BASE}${yol}`, { waitUntil: "networkidle" });
      const t = await metinOf(tz.sayfa, "main");
      denetle(!(await varMi(tz.sayfa, "[data-urun-listesi], [data-urun-bul], [data-urun-formu]")) && /mağaza|store/i.test(t), `kafede ${yol} tek cümle ("${t.replace(/\s+/g, " ").trim().slice(0, 100)}")`);
    }
    await tz.sayfa.goto(`${BASE}/panel`, { waitUntil: "networkidle" });
    const tMenu = await tz.sayfa.evaluate(() => [...document.querySelectorAll("nav a[href]")].map((a) => a.getAttribute("href")));
    denetle(!tMenu.some((h) => h?.startsWith("/panel/magaza")), "Tuzla'nın menüsünde mağaza ekranı yok");
    // Yönetici "Tümü"de: tek cümle
    const ty = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, BRANCH_COOKIE, yonetici, BILGISAYAR, "hepsi");
    await ty.sayfa.goto(`${BASE}${LISTE}`, { waitUntil: "networkidle" });
    denetle(!(await varMi(ty.sayfa, "[data-urun-listesi]")), "Tümü seçiliyken liste yok, tek cümle");

    // 10. Toplu içe aktarma
    console.log("10. Toplu içe aktarma");
    // Ürünler başlığı: yönetici ve müdürde Import; personel yönlendirilir; Tuzla tek cümle
    await y.sayfa.goto(`${BASE}${LISTE}`, { waitUntil: "networkidle" });
    denetle(/Import/.test(await metinOf(y.sayfa, "main [data-ice-aktar]")) && (await ozellik(y.sayfa, "main [data-ice-aktar]", "href")) === ICE, "yöneticinin Ürünler başlığında Import");
    await m.sayfa.goto(`${BASE}${LISTE}`, { waitUntil: "networkidle" });
    denetle(await varMi(m.sayfa, "main [data-ice-aktar]"), "müdürün Ürünler başlığında Import");
    await p.sayfa.goto(`${BASE}${ICE}`, { waitUntil: "networkidle" });
    denetle(!p.sayfa.url().includes(ICE) && !(await varMi(p.sayfa, "[data-ice-aktarma]")), `personel içe aktarmayı açamaz (${p.sayfa.url().replace(BASE, "")})`);
    await tz.sayfa.goto(`${BASE}${ICE}`, { waitUntil: "networkidle" });
    const tzMetin = await metinOf(tz.sayfa, "main");
    denetle(!(await varMi(tz.sayfa, "[data-ice-aktarma]")) && /mağaza|store/i.test(tzMetin), `kafede içe aktarma tek cümle ("${tzMetin.replace(/\s+/g, " ").trim().slice(0, 100)}")`);

    // Katalog indirme: müdürde Cost yok, yöneticide var; başlıklarda Türkçe harf yok; aynı dosya "Nothing to change"
    await m.sayfa.goto(`${BASE}${ICE}`, { waitUntil: "networkidle" });
    const mKatalog = await indir(m.sayfa, "[data-ice-katalog-indir]");
    const mBaslik = basliklarOf(mKatalog.wb);
    denetle(/^Westlands-E2E-products-\d{4}-\d{2}-\d{2}\.xlsx$/.test(mKatalog.ad), `katalog dosyasının adı (${mKatalog.ad})`);
    denetle(mBaslik[0] === "Panel ID" && !mBaslik.some((b) => /cost/i.test(b)), `müdürün kataloğunda Cost yok (${mBaslik.join(", ")})`);
    denetle(!mBaslik.some((b) => /[çğışöüÇĞİŞÖÜ]/.test(b)), "katalog başlıklarında Türkçe harf yok");
    denetle(!/2,100|2100/.test(JSON.stringify(mKatalog.wb.getWorksheet("Products")!.getSheetValues())), "müdürün kataloğunda maliyet değeri yok");
    await dosyaYukle(m.sayfa, mKatalog.ad, XLSX_TURU, mKatalog.bayt);
    denetle((await varMi(m.sayfa, "[data-ice-uygulanacak-yok]")) && /Nothing to change/.test(await metinOf(m.sayfa, "[data-ice-uygula]")), "aynı katalog yeniden yüklenince Nothing to change");
    denetle((await sayacOf(m.sayfa, "yeni")) === 0 && (await sayacOf(m.sayfa, "guncel")) === 0 && (await sayacOf(m.sayfa, "hatali")) === 0, "katalog gidiş-dönüşü: yeni, değişen ve hatalı 0");
    const iy = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, BRANCH_COOKIE, yonetici, BILGISAYAR);
    await iy.sayfa.goto(`${BASE}${ICE}`, { waitUntil: "networkidle" });
    const yKatalog = await indir(iy.sayfa, "[data-ice-katalog-indir]");
    denetle(basliklarOf(yKatalog.wb).at(-1) === "Cost (KES)", `yöneticinin kataloğunda Cost (${basliklarOf(yKatalog.wb).slice(-2).join(", ")})`);
    denetle(basliklarOf(yKatalog.wb, "Instructions").length > 0, "katalogda Instructions sayfası");

    // Hatalı 20 satırlık XLSX: üç genişlikte önizleme, hata nedenleri görünür
    const hatali20 = await xlsx(
      ["SKU", "Name", "Price (KES)", "Category", "Attribute: Colour"],
      [
        ...Array.from({ length: 10 }, (_, i) => [`MC-0${10 + i}`, null, 3_000 + i, null, null]),
        ...Array.from({ length: 5 }, (_, i) => [`IMP20-${i + 1}`, `Cushion ${i + 1}`, 900, "Living > Cushions", "Sand"]),
        ["MC-020", null, "12a", null, null],
        ["IMP20-E1", null, 500, null, null],
        ["IMP20-E2", "No price", null, null, null],
        [null, "No key", 100, null, null],
        ["MC-021", null, -5, null, null],
      ],
    );
    await ucGenislik(yonetici, ICE, "İçe aktarma önizlemesi", async (s) => {
      await dosyaYukle(s, "products.xlsx", XLSX_TURU, hatali20);
      const satirlar = await s.evaluate(() => [...document.querySelectorAll("[data-ice-hata-satiri]")].map((x) => x.textContent ?? ""));
      denetle(satirlar.length === 5 && satirlar.some((x) => /Row 17/.test(x) && /12a/.test(x)), `hata nedenleri görünür (${satirlar.length}: ${satirlar[0]?.slice(0, 80)})`);
      denetle((await sayacOf(s, "guncel")) === 10 && (await sayacOf(s, "yeni")) === 5 && (await sayacOf(s, "hatali")) === 5, "sayaçlar: 10 değişecek, 5 yeni, 5 uygulanmayacak");
      denetle((await s.evaluate(() => document.querySelectorAll("[data-ice-degisiklik]").length)) === 15, "değişiklik satırları");
    });
    // Onay penceresi telefonda: düzen ve dil
    const tel = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, BRANCH_COOKIE, yonetici, TELEFON(320, 640));
    await tel.sayfa.goto(`${BASE}${ICE}`, { waitUntil: "networkidle" });
    await dosyaYukle(tel.sayfa, "products.xlsx", XLSX_TURU, hatali20);
    await tel.sayfa.click("[data-ice-uygula]");
    await tel.sayfa.waitForSelector("dialog[open] [data-ice-onay]");
    denetle(/This adds 5 products, changes 10 and skips 5 rows/.test(await metinOf(tel.sayfa, "[data-ice-onay-metni]")), `onay penceresinin sayıları ("${(await metinOf(tel.sayfa, "[data-ice-onay-metni]")).slice(0, 90)}")`);
    await duzen(tel.sayfa, "İçe aktarma onayı 320 px");
    await ingilizce(tel.sayfa, "İçe aktarma onayı");
    await ekran(tel.sayfa, "ice-aktarma-onay-320");
    // Pencere açıkken başkası ürünü değiştirir: onaylayınca hata ve "Preview again" sayfanın üstünde çizilir ama görünür alana
    // gelir, odak düğmeye geçer (uygulama sayfanın altından çağrıldı)
    await sql`UPDATE perakende_urunler SET fiyat = fiyat + 100, rev = rev + 1 WHERE branch_id = ${SUBE} AND sku = 'MC-014'`;
    const asagida = await tel.sayfa.evaluate(() => window.scrollY);
    await tel.sayfa.click("[data-ice-onay]");
    await tel.sayfa.waitForSelector("[data-ice-yeniden-onizle]", { timeout: 30_000 });
    await bekle(() => tel.sayfa.evaluate(() => !!document.activeElement?.hasAttribute("data-ice-yeniden-onizle")), 5_000, "odak Preview again'e geçmedi").catch(() => {});
    const gorunur = await tel.sayfa.evaluate(() => {
      const h = document.querySelector("[data-ice-hata]")!.getBoundingClientRect();
      const d = document.querySelector("[data-ice-yeniden-onizle]")!.getBoundingClientRect();
      return { ust: Math.round(h.top), alt: Math.round(d.bottom), yukseklik: window.innerHeight, odak: !!document.activeElement?.hasAttribute("data-ice-yeniden-onizle") };
    });
    denetle(
      asagida > 640 && gorunur.ust >= 0 && gorunur.alt <= gorunur.yukseklik && gorunur.odak,
      `320 px'te katalog değişince hata ve Preview again görünür alanda, odak düğmede (önce scrollY ${asagida}; hata üstü ${gorunur.ust}, düğme altı ${gorunur.alt} / ${gorunur.yukseklik}, odak ${gorunur.odak})`,
    );
    denetle(/catalogue changed after the preview/i.test(await metinOf(tel.sayfa, "[data-ice-hata]")), `hata metni ("${(await metinOf(tel.sayfa, "[data-ice-hata]")).slice(0, 90)}")`);
    await tel.sayfa.click("[data-ice-yeniden-onizle]");
    // Yeniden önizleme bitene kadar düğmeler kapalı (bekliyor); bitince hata yok, Apply açık
    await bekle(async () => !(await varMi(tel.sayfa, "[data-ice-hata]")) && (await varMi(tel.sayfa, "[data-ice-uygula]:not([disabled])")), 30_000, "yeniden önizleme gelmedi").catch(() => {});
    denetle(
      !(await varMi(tel.sayfa, "[data-ice-hata]")) && (await varMi(tel.sayfa, "[data-ice-uygula]:not([disabled])")) && (await sayacOf(tel.sayfa, "guncel")) === 10,
      "Preview again sonrası önizleme yenilendi, Apply açık",
    );
    await tel.baglam.close();

    // BOM'lu ";" ayıraçlı CSV (768 px)
    const tablet = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, BRANCH_COOKIE, mudur, TELEFON(768, 1024));
    await tablet.sayfa.goto(`${BASE}${ICE}`, { waitUntil: "networkidle" });
    const csv = Buffer.from("﻿SKU;Name;Price (KES);Category\r\nCSV-1;Cotton Throw;2400;Living > Throws\r\nCSV-2;Wool Throw;3100;Living > Throws\r\n", "utf8");
    await dosyaYukle(tablet.sayfa, "products.csv", "text/csv", csv);
    denetle((await sayacOf(tablet.sayfa, "yeni")) === 2 && (await sayacOf(tablet.sayfa, "hatali")) === 0, "BOM'lu ';' ayıraçlı CSV önizlenir: 2 yeni");
    denetle(/Cotton Throw/.test(await metinOf(tablet.sayfa, "[data-ice-onizleme]")), "CSV'deki ad doğru okunur");
    await duzen(tablet.sayfa, "CSV önizlemesi 768 px");
    await tablet.baglam.close();

    // 3.500 satırlık XLSX (1280 px): önizleme → onay → uygula → sonuç → hatalı satırlar dosyası → geri al
    const yeniSayisi = 3_483;
    const buyuk = await xlsx(
      ["SKU", "Barcode", "Name", "Price (KES)", "Category", "Attribute: Colour", "Attribute: Size"],
      [
        ...Array.from({ length: 10 }, (_, i) => [`MC-0${22 + i}`, null, null, 5_000, null, null, null]),
        ...Array.from({ length: yeniSayisi }, (_, i) => [`IMP-${i + 1}`, ean13(`628${String(i + 1).padStart(9, "0")}`), `Imported Towel ${i + 1}`, 1_500 + (i % 100), "Bath > Imported", ["Sand", "Navy"][i % 2], "70x140"]),
        ...Array.from({ length: 7 }, (_, i) => [`IMP-E${i + 1}`, null, `Broken ${i + 1}`, "abc", null, null, null]),
      ],
    );
    const mc22 = (await sql<{ id: number; fiyat: number }[]>`SELECT id, fiyat FROM perakende_urunler WHERE branch_id = ${SUBE} AND sku = 'MC-022'`)[0];
    await iy.sayfa.goto(`${BASE}${ICE}`, { waitUntil: "networkidle" });
    await dosyaYukle(iy.sayfa, "products-3500.xlsx", XLSX_TURU, buyuk);
    denetle((await sayacOf(iy.sayfa, "yeni")) === yeniSayisi && (await sayacOf(iy.sayfa, "guncel")) === 10 && (await sayacOf(iy.sayfa, "hatali")) === 7, "3.500 satır önizlendi: 3.483 yeni, 10 değişecek, 7 uygulanmayacak");
    await iy.sayfa.click("[data-ice-uygula]");
    await iy.sayfa.waitForSelector("dialog[open] [data-ice-onay]");
    const onayMetni = await metinOf(iy.sayfa, "[data-ice-onay-metni]");
    denetle(/This adds 3,483 products, changes 10 and skips 7 rows/.test(onayMetni), `onay penceresinin sayıları ("${onayMetni.slice(0, 90)}")`);
    await ingilizce(iy.sayfa, "Büyük içe aktarmanın onayı");
    await iy.sayfa.click("[data-ice-onay]");
    await iy.sayfa.waitForURL(/\?aktarma=\d+$/, { timeout: 60_000 });
    await iy.sayfa.waitForSelector("[data-ice-sonuc]", { timeout: 60_000 });
    await iy.sayfa.waitForSelector("[data-ice-geri-al]", { timeout: 60_000 });
    const aktarmaId = Number(/aktarma=(\d+)/.exec(iy.sayfa.url())![1]);
    denetle(/3,483 products added, 10 updated, 0 restored/.test(await metinOf(iy.sayfa, "[data-ice-sonuc]")), `sonuç ("${(await metinOf(iy.sayfa, "[data-ice-sonuc]")).slice(0, 90)}")`);
    const [yazilan] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM perakende_urunler WHERE branch_id = ${SUBE} AND sku LIKE 'IMP-%' AND arsivlendi_at IS NULL`;
    denetle(yazilan.n === yeniSayisi, `3.483 ürün yazıldı (${yazilan.n})`);
    denetle((await urunOku(mc22.id)).fiyat === 5_000_00, "MC-022'nin fiyatı güncellendi");
    const hataDosyasi = await indir(iy.sayfa, "[data-ice-hatalari-indir]");
    const hataSayfasi = hataDosyasi.wb.getWorksheet("Products");
    denetle(
      basliklarOf(hataDosyasi.wb)[0] === "Error" && hataSayfasi?.actualRowCount === 8 && hataDosyasi.ad === `Westlands-E2E-import-${aktarmaId}-errors.xlsx`,
      `hatalı satırlar dosyası: Error sütunu, 7 satır (${hataDosyasi.ad}, ${hataSayfasi?.actualRowCount})`,
    );
    await y.sayfa.goto(`${BASE}${LISTE}/${mc22.id}`, { waitUntil: "networkidle" });
    denetle(/import/.test(await metinOf(y.sayfa, "[data-gecmis-ice='aktarma']")), "ürün geçmişinde içe aktarma rozeti");
    await iy.sayfa.click("[data-ice-geri-al]");
    await iy.sayfa.waitForSelector("dialog[open] [data-ice-geri-onay]", { timeout: 30_000 });
    const geriMetni = await metinOf(iy.sayfa, "[data-ice-geri-metni]");
    denetle(/10 products go back to their previous values, 3,483 products are archived, 0 products/.test(geriMetni), `geri almanın önizlemesi ("${geriMetni.slice(0, 100)}")`);
    await ingilizce(iy.sayfa, "Geri alma penceresi");
    await iy.sayfa.click("[data-ice-geri-onay]");
    await iy.sayfa.waitForSelector("[data-ice-geri-alindi]", { timeout: 60_000 });
    const [kalan] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM perakende_urunler WHERE branch_id = ${SUBE} AND sku LIKE 'IMP-%' AND arsivlendi_at IS NULL`;
    denetle(kalan.n === 0 && (await urunOku(mc22.id)).fiyat === mc22.fiyat, `geri alındı: eklenenler arşivde, fiyat eski haline döndü (${kalan.n})`);
    denetle((await ozellik(iy.sayfa, "[data-ice-gecmis-satiri='geri_alindi']", "data-ice-gecmis-satiri")) === "geri_alindi", "son içe aktarmalarda Undone");
    await y.sayfa.goto(`${BASE}${LISTE}/${mc22.id}`, { waitUntil: "networkidle" });
    denetle(await varMi(y.sayfa, "[data-gecmis-ice='geri']"), "ürün geçmişinde geri alma rozeti");
    await ucGenislik(yonetici, `${ICE}?aktarma=${aktarmaId}`, "İçe aktarmanın sonucu (geri alındı)", async (s) => {
      await s.waitForSelector("[data-ice-geri-alindi]");
    });
    // ?aktarma= görünümünde "Choose another file": seçici açılır, seçilen dosya önizlenir (bileşen yeniden kurulmaz); adres
    // yeni taslağı gösterir, sayfa yenilenince de taslak görünür
    const [secici] = await Promise.all([iy.sayfa.waitForEvent("filechooser", { timeout: 15_000 }), iy.sayfa.click("[data-ice-baska-dosya]")]);
    await secici.setFiles({ name: "second.csv", mimeType: "text/csv", buffer: csv });
    await iy.sayfa.waitForSelector("[data-ice-onizleme='taslak']", { timeout: 30_000 });
    const [ikinci] = await sql<{ id: number }[]>`SELECT id FROM perakende_ice_aktarmalar WHERE branch_id = ${SUBE} AND dosya_adi = 'second.csv' AND durum = 'taslak'`;
    denetle(
      !!ikinci && /second\.csv/.test(await metinOf(iy.sayfa, "[data-ice-onizleme] h2")) && (await sayacOf(iy.sayfa, "yeni")) === 2,
      `?aktarma= görünümünde Choose another file: seçilen dosya önizlenir ("${(await metinOf(iy.sayfa, "[data-ice-onizleme] h2")).slice(0, 60)}", taslak ${ikinci?.id ?? "yok"})`,
    );
    denetle(!!ikinci && iy.sayfa.url().endsWith(`${ICE}?aktarma=${ikinci.id}`), `adres yeni taslağı gösterir (${iy.sayfa.url().replace(BASE, "")})`);
    await iy.sayfa.reload({ waitUntil: "networkidle" });
    denetle(
      (await ozellik(iy.sayfa, "[data-ice-onizleme]", "data-ice-aktarma-id")) === String(ikinci?.id) && (await varMi(iy.sayfa, "[data-ice-uygula]:not([disabled])")),
      "sayfa yenilenince taslak ve Apply görünür",
    );
    await iy.baglam.close();

    // Türkçe şube: "Son içe aktarmalar"ın "Aç" bağlantısı da 44 px (kısa metin)
    await sql`UPDATE branches SET locale = 'tr' WHERE id = ${SUBE}`;
    const trTel = await oturumlu(tarayici, imzala, session.SESSION_COOKIE, BRANCH_COOKIE, yonetici, TELEFON(320, 640));
    await trTel.sayfa.goto(`${BASE}${ICE}`, { waitUntil: "networkidle" });
    denetle((await metinOf(trTel.sayfa, "[data-ice-gecmis-ac]")).trim() === "Aç", `Türkçe şubede bağlantı "Aç" ("${(await metinOf(trTel.sayfa, "[data-ice-gecmis-ac]")).trim()}")`);
    await duzen(trTel.sayfa, "İçe aktarma Türkçe 320 px");
    await trTel.baglam.close();
    await sql`UPDATE branches SET locale = 'en' WHERE id = ${SUBE}`;

    // 12. Etiket (KP-52)
    console.log("12. Etiket (müdür, 1280 px)");
    await sql`INSERT INTO perakende_urunler ${sql(
      [null, null, "6290000008885", null].map((barkod, i) => ({ branch_id: SUBE, ad: `Zigon Label ${i + 1}${i === 2 ? " Printed Reversible Duvet Cover Set With Fitted Sheet And Two Pillowcases Double" : ""}`, barkod, nitelikler: sql.json(i === 2 ? [{ name: "Colour", value: "Antique White" }, { name: "Size", value: "200x220 cm" }] : []), satis_birimi: "adet", fiyat: i === 3 ? 0 : 1_250_00, liste_fiyati: i === 0 ? 1_500_00 : null })),
    )}`;
    const ETIKETLI = `${LISTE}?q=Zigon`;
    await m.sayfa.goto(`${BASE}${ETIKETLI}`, { waitUntil: "networkidle" });
    await m.sayfa.click("[data-etiket-ac]");
    await m.sayfa.waitForSelector("[data-etiket-sayisi='3']", { timeout: 20_000 });
    denetle(/3 labels on 1 page/.test(await metinOf(m.sayfa, "[data-etiket-sayisi]")), "süzgecin tamamı: 3 etiket, 1 sayfa");
    denetle((await ozellik(m.sayfa, "[data-etiket-barkodsuz]", "data-etiket-barkodsuz")) === "2", "barkodsuz 2 ürün yazıyor");
    denetle(/last digit doesn't match/.test(await metinOf(m.sayfa, "[data-etiket-cizgisiz]")), "sağlaması tutmayan kod nedeniyle yazıyor");
    denetle(/Zigon Label 4/.test(await metinOf(m.sayfa, "[data-etiket-fiyatsiz='1']")), "fiyatı 0 olan ürün basılmıyor, adıyla yazıyor");
    denetle(!(await varMi(m.sayfa, "[data-etiket-kisalan]")), "orta boyda adların hepsi sığıyor");
    await m.sayfa.click("[data-etiket-boyu='kucuk']");
    denetle(/Zigon Label 3[^]*fits in full: Product and small shelf label, Shelf label/.test(await metinOf(m.sayfa, "[data-etiket-kisalan='1']")), "küçük boyda adı kısalan ürün, tam sığdığı boylarla yazıyor");
    await m.sayfa.click("[data-etiket-boyu='orta']");
    await m.sayfa.fill("[data-etiket-kopya]", "7");
    await m.sayfa.fill("[data-etiket-baslangic]", "2");
    denetle(/21 labels on 2 pages/.test(await metinOf(m.sayfa, "[data-etiket-sayisi]")), `kopya ve başlangıç sayfaya yansıyor ("${await metinOf(m.sayfa, "[data-etiket-sayisi]")}")`);
    await m.sayfa.click("[data-kod-ver]");
    await m.sayfa.waitForSelector("[data-kod-verilen='2']", { timeout: 30_000 });
    const verilen = await sql<{ barkod: string }[]>`SELECT barkod FROM perakende_urunler WHERE branch_id = ${SUBE} AND ad LIKE 'Zigon%' ORDER BY id`;
    denetle(verilen.slice(0, 2).every((x) => /^20\d{11}$/.test(x.barkod) && ean13(x.barkod.slice(0, 12)) === x.barkod) && verilen[2].barkod === "6290000008885", `mağaza içi kod yazıldı, var olan barkod aynı (${verilen.map((x) => x.barkod).join(", ")})`);
    await bekle(async () => !(await varMi(m.sayfa, "[data-etiket-barkodsuz]")), 10_000, "barkodsuz listesi boşalmadı");
    const [pdf] = await Promise.all([m.sayfa.waitForEvent("download", { timeout: 30_000 }), m.sayfa.click("[data-etiket-indir]")]);
    const pdfBayt = readFileSync((await pdf.path())!);
    denetle(/^labels-\d{4}-\d\d-\d\d\.pdf$/.test(pdf.suggestedFilename()) && pdfBayt.subarray(0, 5).toString() === "%PDF-", `PDF indi (${pdf.suggestedFilename()}, ${pdfBayt.length} bayt)`);
    denetle(/refreshes its products/.test(await metinOf(m.sayfa, "[data-etiket-kasa-uyarisi]")), "kasanın yeni fiyatı ne zaman aldığı yazıyor");
    denetle((await ozellik(m.sayfa, "[data-etiket-indirim]", "data-etiket-indirim")) === "1" && !(await varMi(m.sayfa, "[data-etiket-indirim]:checked")), "indirimde 1 ürün: eski fiyat seçeneği var, kapalı");
    await m.sayfa.click("[data-etiket-indirim]");
    const [indirimli] = await Promise.all([m.sayfa.waitForEvent("download", { timeout: 30_000 }), m.sayfa.click("[data-etiket-indir]")]);
    const indirimliBayt = readFileSync((await indirimli.path())!);
    denetle(indirimliBayt.subarray(0, 5).toString() === "%PDF-" && indirimliBayt.length !== pdfBayt.length, `eski fiyatlı PDF indi (${indirimliBayt.length} bayt)`);

    // Formda fiyat düşünce eski fiyat önerisi: yalnız liste fiyatı alanı dolar
    const [ikinciEtiket] = await sql<{ id: number; rev: number }[]>`SELECT id, rev FROM perakende_urunler WHERE branch_id = ${SUBE} AND ad = 'Zigon Label 2'`;
    await m.sayfa.goto(`${BASE}${LISTE}/${ikinciEtiket.id}`, { waitUntil: "networkidle" });
    denetle(!(await varMi(m.sayfa, "[data-eski-fiyati-goster]")), "fiyat değişmeden öneri yok");
    await m.sayfa.fill("[data-alan='fiyat']", "1000");
    await m.sayfa.waitForSelector("[data-eski-fiyati-goster]", { timeout: 10_000 });
    denetle(/Show the old price \(1,250\sKES\) struck through/.test(await metinOf(m.sayfa, "[data-eski-fiyati-goster]")), `öneri eski fiyatı yazıyor ("${await metinOf(m.sayfa, "[data-eski-fiyati-goster]")}")`);
    await m.sayfa.click("[data-eski-fiyati-goster]");
    const listeAlani = await m.sayfa.evaluate(() => (document.querySelector("[data-alan='listeFiyati']") as HTMLInputElement).value);
    denetle(await m.sayfa.evaluate(() => document.activeElement?.getAttribute("data-alan") === "listeFiyati"), "öneriden sonra odak liste fiyatı alanında");
    const [kaydi] = await sql<{ rev: number; liste: number | null }[]>`SELECT rev, liste_fiyati AS liste FROM perakende_urunler WHERE id = ${ikinciEtiket.id}`;
    denetle(listeAlani === "1250" && kaydi.rev === ikinciEtiket.rev && kaydi.liste === null, `öneri yalnız alanı dolduruyor (${listeAlani}), ürün kaydedilmedi`);
    await ucGenislik(mudur, `${LISTE}/${ikinciEtiket.id}`, "Eski fiyat önerisi", async (s) => {
      await s.fill("[data-alan='fiyat']", "1000");
      await s.waitForSelector("[data-eski-fiyati-goster]", { timeout: 10_000 });
    });
    await ucGenislik(mudur, ETIKETLI, "Etiket penceresi", async (s) => {
      await s.click("[data-sayfayi-sec]");
      await s.click("[data-etiket-ac]");
      await s.waitForSelector("[data-etiket-sayisi='3']", { timeout: 20_000 });
    });
    const tuzlaUcu = await tz.sayfa.evaluate(async (sube) => (await fetch("/api/magaza/etiket", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sube, hedef: { suzgec: {} }, boy: "orta", kopya: 1, baslangic: 1 }) })).status, SUBE);
    denetle(tuzlaUcu === 400, `kafenin müdürüne etiket verilmez (${tuzlaUcu})`);

    for (const x of [y, m, mt, p, tz, ty]) await x.baglam.close();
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

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
