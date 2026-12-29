/**
 * Türkiye ve Kenya mağazalarının ayrımı (sahibin kararı, 15 Aralık 2026: "Türkiye ve Kenya ayrı; mağazalarda ona göre ayrım
 * yap"): gerçek tarayıcı denemesi. Koşul hep şubenin ülkesinden (branches.country), arayüz dilinden değil; gizlenen alanın
 * kayıtlı değeri silinmez. Panelin derlenmiş hali (`next build`) kendi portunda ve kendi veritabanında açılır; Chromium
 * (Playwright) ile:
 *
 * 1. Türkiye mağazası (TRY, Türkçe), yönetici, 1280 / 768 / 320 px: yeni ürün formunda ve KRA değerleri veritabanına doğrudan
 *    yazılmış (menşe ülke CN) ürünün formunda KRA bölümü (`data-kra`) ve KRA alanları yok; kategori ipucu Türkçe örnek
 *    ("Yatak odası > Ev tekstili > Nevresim takımı"). Ürünün adı değişip kaydedilince menşe ülke, ambalaj ve miktar birimi,
 *    sınıflandırma kodu veritabanında yerinde; KDV oranı değişince ürün geçmişinde "KDV oranı" (vergi kodu değil), işlem
 *    geçmişinde de. Ürünler'de kategori seçiliyken "sınıflandırma kodu ata" düğmesi yok; toplu işlemin türlerinde
 *    sınıflandırma kodu yok, "KDV oranı ata" var.
 * 2. Türkiye mağazası içe aktarma (yönetici, 1280 ve 320 px): ekranda KRA geçmez; "Kataloğu indir" ile inen .xlsx'te KRA
 *    sütunu yok, vergi sütunu "KDV oranı", Açıklama sayfası KRA demez, KRA'lı ürünün değerleri dosyada yok (dosya projenin
 *    okuyucusuyla okunur: src/server/tablo/xlsx-oku.ts). KRA sütunlu CSV'nin önizlemesinde "Yok sayılan sütunlar" notu,
 *    değişen alanlarda menşe ülke yok, KDV oranı "%10"; önizleme uygulanmaz, veritabanı değişmez.
 * 3. Türkiye mağazası mal kabul açma formu, 1280 / 768 / 320 px: "İthalat"ta belge numarasının örneği Türkiye'nin (gümrük
 *    beyannamesi), "Tedarikçi"de e-Fatura numarası; Kenya örneği yok, örnek kutuya sığar.
 * 4. Kenya mağazası (KES, İngilizce), müdür 320 px (ve 768 px): kategori düğmesi var ve toplu işlemi sınıflandırma koduyla
 *    açar, seçimin toplu işleminde de sınıflandırma kodu var; yeni ürün formunda KRA bölümü var ve dört alan kaydedilir
 *    (veritabanında); İngilizce bölgede Türkçe harf yok; mal kabulde Kenya örnekleri.
 * 5. Şube tarafı, yönetici 1280 px: Şubeler listesinde Kenya mağazasının satırında Paraşüt çipi yok (Alıcılar çipi var),
 *    Türkiye mağazasında ve kafelerde var; Ayarlar › Şube ayarları özetinde ("Tümü") Kenya mağazası için Paraşüt ve komisyon
 *    yok, Türkiye mağazasında Paraşüt var komisyon yok, Tuzla'da ikisi de; Kenya mağazasının Şube ayarları'nda Paraşüt kartı
 *    yok, Türkiye mağazasının kartının hedeflerinde Kenya mağazası yok; bağlama eylemi doğrudan çağrılınca iki yönde de
 *    reddedilir (veritabanı ve işlem geçmişi değişmez); zil Kenya mağazası seçiliyken kasa raporu satırı içermez, Tuzla
 *    seçiliyken içerir; Personel belgelerinde Kenya mağazasının kişisinde SGK işe giriş eksik sayılmaz ve yeni belgede
 *    seçilemez (Türkiye mağazasının kişisinde sayılır ve seçilir).
 * 6. Kafe Tuzla: mağaza ekranları (Ürünler, İçe aktar, Mal kabul) kafe cümlesi; Şubeler satırı, Ayarlar özeti ve zil satırı
 *    bugünkü gibi (5'te); Tuzla'nın şube ayarları ve menü işareti deneme boyunca oynamadı.
 * 7. Düzen: 320 ve 768 px'te (dokunmatik) yatay taşma yok; değişen denetimler (toplu işlemin tür seçimi, mal kabulün belge
 *    numarası kutusu) en az 44 px ve ekranın içinde; 1280 px'te taşma yok.
 *
 *   dropdb --if-exists lm_trke_e2e && createdb lm_trke_e2e
 *   DATABASE_URL=postgres://localhost/lm_trke_e2e npx tsx scripts/predeploy.ts     # göçler ve başlangıç verisi (yerel)
 *   npx next build        # Turbopack (Tailwind yalnız onun yükleyicisinde: 44 px ölçümü biçimli çizimle anlamlı)
 *   NODE_PATH=<playwright'ın node_modules'ü> E2E_DATABASE_URL=postgres://localhost/lm_trke_e2e npx tsx scripts/magaza-tr-ke-e2e.ts
 *
 * Seçenekler (ortam): E2E_PORT (3932), E2E_EKRAN (ekran görüntülerinin klasörü; verilmezse alınmaz). Tam sayfa görüntü
 * dokunmatik öykünmenin kaba işaretçisini (pointer: coarse) düşürebilir: görüntü o sayfadaki son ölçümden sonra alınır, 44 px
 * denetimi için görüntüsüz koşun. Playwright panelin bağımlılığı değil: projede yoksa NODE_PATH'teki kurulum kullanılır.
 * Bağlama eylemi doğrudan çağrılırken kimliği derlemenin `.next/server/server-reference-manifest.json`'ından okunur. Yalnız
 * kendi şubelerine (e2e-trke-try, e2e-trke-kes) ve kişilerine (e2e-trke-*@ornek.test) yazar; önceki koşunun izleri önce
 * silinir. Saf kurallar tests/tr-ke-sube-ayarlari.test.ts, tests/perakende-ice-aktarma.test.ts, tests/magaza-urun.test.ts,
 * tests/perakende-katalog.test.ts, tests/magaza-mal-kabul.test.ts ve tests/personel-belge.test.ts.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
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
const PORT = Number(process.env.E2E_PORT ?? 3932);
const BASE = `http://localhost:${PORT}`;
const EKRAN = process.env.E2E_EKRAN?.trim() || null;
const TRY = "e2e-trke-try";
const KES = "e2e-trke-kes";
const SUBELER = [TRY, KES];
const TRY_ADI = "Moda E2E";
const KES_ADI = "Kilimani E2E";
const LISTE = "/panel/magaza/urunler";
const ICE = "/panel/magaza/urunler/ice-aktar";
const MAL_KABUL = "/panel/magaza/mal-kabul/yeni";
const BELGELER = "/panel/personel/belgeler";
const EPOSTALAR = ["e2e-trke-yonetici@ornek.test", "e2e-trke-kes-mudur@ornek.test"];
const STOKLU = ["barkod", "varyant", "stok", "malkabul", "sayim"];
/** Personel belgelerinin kişileri (staff): Türkiye mağazasının ve Kenya mağazasının */
const KISI_TR = "Deniz TRKE";
const KISI_KE = "Njeri TRKE";
/** Türkiye mağazasının eski ürününe veritabanında doğrudan yazılmış KRA değerleri (kural öncesi kayıt) */
const KRA_ESKI = { mense_ulke: "CN", ambalaj_birimi: "BX", miktar_birimi: "U", siniflandirma_kodu: "5020230500" } as const;
const KRA_SUTUNLARI = ["mense_ulke", "ambalaj_birimi", "miktar_birimi", "siniflandirma_kodu"] as const;
/** Kenya'da formdan yazılan KRA değerleri */
const KRA_KE = { menseUlke: "CN", ambalajBirimi: "BX", miktarBirimi: "U", siniflandirmaKodu: "5020230500" } as const;

// Ekrandaki metinler (kodda: src/lib/perakende/urun-metin.ts, mal-kabul-metin.ts, ice-aktarma-metin.ts, staff-docs.ts,
// src/app/panel/personel/belgeler/page.tsx)
const KATEGORI_IPUCU_TR = "Seviyeler > ile: Yatak odası > Ev tekstili > Nevresim takımı";
const KAFE_URUN = "Bu şube kafe: ürün kataloğu yalnız mağazada tutulur.";
const KAFE_MAL_KABUL = "Bu şube mağaza değil: mal kabul yalnız mağaza şubesinde barkodla yapılır.";
const YER_TUTUCU = {
  TR: { ithalat: "Örn. 26341300IM000123", tedarikci: "Örn. ABC2026000000042" },
  KE: { ithalat: "e.g. 24KE0001234", tedarikci: "e.g. INV-0042" },
} as const;
const BELGE_ACIKLAMASI_YURT_DISI = "Hijyen eğitimi, sağlık raporu ve diğer belgeler; bitişe 30 gün kala hatırlatılır.";
const EKSIK_ALT_METNI_YURT_DISI = "Hijyen ya da sağlık raporu girilmemiş";
const TOPLU_TR = [
  ["fiyat", "Fiyat ata"],
  ["yuzde", "Yüzdeyle artır ya da azalt"],
  ["indirim", "İndirim yap"],
  ["indirim_kaldir", "İndirimi kaldır"],
  ["vergi", "KDV oranı ata"],
];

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
interface Indirme {
  suggestedFilename(): string;
  path(): Promise<string | null>;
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
  keyboard: { press(k: string): Promise<void> };
  screenshot(o: Record<string, unknown>): Promise<unknown>;
  on(olay: "pageerror", f: (e: Error) => void): void;
  setInputFiles(s: string, f: { name: string; mimeType: string; buffer: Buffer }): Promise<void>;
  waitForEvent(olay: "download", o?: Record<string, unknown>): Promise<Indirme>;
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
type KisiAdi = "yonetici" | "kesMudur";
type UrunAdi = "nevresim" | "havlu" | "sepet" | "duvet" | "towel";

/** Deneme mağazaları, kişiler, ürünler ve personel; önceki koşunun izleri önce silinir (yalnız bu yerel veritabanı) */
async function hazirla(sql: postgres.Sql): Promise<{ k: Record<KisiAdi, Kisi>; u: Record<UrunAdi, number>; havluBarkod: string }> {
  const belgeler = sql`SELECT id FROM magaza_stok_belgeleri WHERE branch_id IN ${sql(SUBELER)}`;
  await sql`DELETE FROM magaza_stok_cihazlari WHERE belge_id IN (${belgeler})`;
  await sql`DELETE FROM magaza_stok_belge_satirlari WHERE belge_id IN (${belgeler})`;
  await sql`DELETE FROM magaza_stok_okutmalari WHERE belge_id IN (${belgeler})`;
  await sql`DELETE FROM magaza_stok_belgeleri WHERE branch_id IN ${sql(SUBELER)}`;
  await sql`DELETE FROM magaza_stok_ozetleri WHERE branch_id IN ${sql(SUBELER)}`;
  await sql`DELETE FROM perakende_ice_aktarma_urunleri WHERE aktarma_id IN (SELECT id FROM perakende_ice_aktarmalar WHERE branch_id IN ${sql(SUBELER)})`;
  await sql`DELETE FROM perakende_ice_aktarmalar WHERE branch_id IN ${sql(SUBELER)}`;
  await sql`DELETE FROM perakende_urun_gecmisi WHERE branch_id IN ${sql(SUBELER)}`;
  await sql`DELETE FROM perakende_urunler WHERE branch_id IN ${sql(SUBELER)}`;
  // Personel ve belgeleri (staff_documents kişiyle silinir: cascade)
  await sql`DELETE FROM staff WHERE branch_id IN ${sql(SUBELER)}`;
  await sql`DELETE FROM branch_settings WHERE branch_id IN ${sql(SUBELER)}`;
  await sql`DELETE FROM integration_state WHERE key IN ${sql(SUBELER.map((x) => `pos_menu:${x}`))}`;
  await sql`DELETE FROM activity_log WHERE branch_id IN ${sql(SUBELER)} OR user_id IN (SELECT id FROM users WHERE email IN ${sql(EPOSTALAR)})`;
  await sql`DELETE FROM users WHERE email IN ${sql(EPOSTALAR)}`;
  // Mağazalar: varsa alanları yeniden yazılır (başka tablolar şubeye bağlı kalmış olabilir)
  for (const [id, ad, ulke, para, dil, sira] of [
    [TRY, TRY_ADI, "TR", "TRY", "tr", 46],
    [KES, KES_ADI, "KE", "KES", "en", 47],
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
    yonetici: await kisi("TRKE Yönetici", EPOSTALAR[0], "admin", null),
    kesMudur: await kisi("Achieng", EPOSTALAR[1], "manager", KES),
  };
  const satir = (sube: string, onek: string, i: number, ad: string, kategori: string, fiyat: number, vergi: string | null, kra = false) => ({
    branch_id: sube,
    ad,
    barkod: barkodOf(onek, i),
    sku: `TK-${onek}-${String(i).padStart(3, "0")}`,
    kategori_yolu: kategori,
    satis_birimi: "adet",
    fiyat,
    vergi_kodu: vergi,
    mense_ulke: kra ? KRA_ESKI.mense_ulke : null,
    ambalaj_birimi: kra ? KRA_ESKI.ambalaj_birimi : null,
    miktar_birimi: kra ? KRA_ESKI.miktar_birimi : null,
    siniflandirma_kodu: kra ? KRA_ESKI.siniflandirma_kodu : null,
  });
  const satirlar = [
    satir(TRY, "869", 701, "Nevresim Takımı", "Yatak Odası > Nevresim", 1_890_00, "20"),
    satir(TRY, "869", 702, "Banyo Havlusu", "Banyo > Havlu", 349_90, null),
    // Kural öncesi kaydedilmiş KRA değerli Türkiye ürünü (veri kaybı yok: değerler yerinde kalmalı)
    satir(TRY, "869", 703, "Bambu Sepet", "Banyo > Sepet", 459_00, "20", true),
    satir(KES, "629", 701, "Duvet Cover", "Bedroom > Bed Linen", 4_990_00, null),
    satir(KES, "629", 702, "Bath Towel", "Bath > Towels", 1_250_00, "A"),
  ];
  const ids = await sql<{ id: number; ad: string }[]>`INSERT INTO perakende_urunler ${sql(satirlar)} RETURNING id, ad`;
  const id = (ad: string) => ids.find((x) => x.ad === ad)!.id;
  const u: Record<UrunAdi, number> = {
    nevresim: id("Nevresim Takımı"),
    havlu: id("Banyo Havlusu"),
    sepet: id("Bambu Sepet"),
    duvet: id("Duvet Cover"),
    towel: id("Bath Towel"),
  };
  await sql`INSERT INTO staff (branch_id, name, active) VALUES (${TRY}, ${KISI_TR}, true), (${KES}, ${KISI_KE}, true)`;
  return { k, u, havluBarkod: barkodOf("869", 702) };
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
const yukseklik = (w: number) => (w === 320 ? 640 : 1024);

/**
 * Yatay taşma yok; verilen değişen denetimler görünür, ekranın içinde ve (dokunmatikte) en az 44 px. 44 px kuralı kaba
 * işaretçide (pointer: coarse): ölçmeden önce beklenir, gelmezse ölçüm yine yapılır ve durumu satıra yazılır
 */
async function duzen(sayfa: Sayfa, ad: string, hedefler: string[], dokunmatik = true): Promise<void> {
  const d = await sayfa.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  // Taşma varsa ekranın sağından en çok taşan üç öğe (etiket, sınıfın başı, metnin başı) satıra yazılır
  const tasan =
    d.sw > d.cw
      ? await sayfa.evaluate((cw) =>
          [...document.querySelectorAll("body *")]
            .map((e) => ({ e, r: e.getBoundingClientRect().right }))
            .filter((x) => x.r > cw + 0.5)
            .sort((a, b) => b.r - a.r)
            .slice(0, 3)
            .map((x) => `${x.e.tagName.toLowerCase()}.${String(x.e.getAttribute("class") ?? "").slice(0, 40)} "${(x.e.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 50)}" ${Math.round(x.r)}`)
            .join(" | "),
        d.cw)
      : "";
  denetle(d.sw <= d.cw, `${ad}: yatay taşma yok (${d.sw} / ${d.cw} px)${tasan ? ` (taşan: ${tasan})` : ""}`);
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
  denetle(sayi > 0 && disarida.length === 0, `${ad}: ${sayi} değişen denetim ekranın içinde${disarida.length ? ` (dışarıda: ${disarida.join(", ")})` : ""}`);
  if (!dokunmatik) return;
  const kaba = await sayfa.evaluate(() => `${matchMedia("(pointer: coarse)").matches}`);
  denetle(sayi > 0 && kucuk.length === 0, `${ad}: değişen denetimler en az 44 px [coarse ${kaba}]${kucuk.length ? ` (küçük: ${kucuk.join(", ")})` : ""}`);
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
/** Yazı kutusunun yer tutucusu kutuya sığıyor mu: yer tutucunun genişliği (kutunun yazı tipiyle) ve kutunun iç genişliği */
const yerTutucuSigar = (sayfa: Sayfa, s: string) =>
  sayfa.evaluate((x) => {
    const el = document.querySelector(x) as HTMLInputElement | null;
    if (!el) return { metin: "", gen: 0, ic: 0 };
    const st = getComputedStyle(el);
    const c = document.createElement("canvas").getContext("2d")!;
    c.font = `${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
    return { metin: el.placeholder, gen: Math.round(c.measureText(el.placeholder).width), ic: Math.round(el.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight)) };
  }, s);
const TURKCE = /[çğışöüÇĞİŞÖÜ]/g;
/** İngilizce bölgenin (lang=en) metni ve içindeki Türkçe harfler */
async function ingilizce(sayfa: Sayfa, ad: string): Promise<void> {
  const metin = await sayfa.evaluate(() => [...document.querySelectorAll("main [lang='en']")].map((x) => x.textContent ?? "").join(" "));
  const tr = metin.match(TURKCE);
  denetle(metin.length > 20 && !tr, `${ad}: İngilizce, Türkçe harf yok${tr ? ` (${tr.join("")})` : ""}`);
}

/** Düğmeyle indirilen .xlsx: tarayıcının indirmesi beklenir, exceljs ile açılır (baytlar da döner: projenin okuyucusu için) */
async function indir(sayfa: Sayfa, secici: string): Promise<{ ad: string; bayt: Buffer; wb: ExcelJS.Workbook }> {
  const [d] = await Promise.all([sayfa.waitForEvent("download", { timeout: 30_000 }), sayfa.click(secici)]);
  const yol = await d.path();
  if (!yol) throw new Error(`İndirme yok: ${secici}`);
  const bayt = readFileSync(yol);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bayt as unknown as ArrayBuffer);
  return { ad: d.suggestedFilename(), bayt, wb };
}

/** Kitabın bir sayfasının bütün hücre yazıları (satır satır) */
function sayfaMetni(wb: ExcelJS.Workbook, ad: string): string {
  const parca: string[] = [];
  wb.getWorksheet(ad)?.eachRow((r) => r.eachCell((c) => parca.push(c.text)));
  return parca.join("\n");
}

/** Dosyayı içe aktarmanın gizli kutusuna verir; önizleme ya da dosya hatası gelene dek bekler */
async function dosyaYukle(sayfa: Sayfa, ad: string, mimeType: string, buffer: Buffer): Promise<void> {
  await sayfa.waitForSelector("[data-ice-dosya-input]", { state: "attached", timeout: 30_000 });
  await sayfa.setInputFiles("[data-ice-dosya-input]", { name: ad, mimeType, buffer });
  await sayfa.waitForSelector("[data-ice-onizleme], [data-ice-dosya-hatasi], [data-ice-hata]", { timeout: 60_000 }).catch(() => {});
}

/** KRA sütunlu Türkiye CSV'si: havlunun adı ve KDV oranı değişir, KRA sütunları yok sayılmalı */
const kraCsv = (havluBarkod: string) =>
  Buffer.from(
    "﻿" +
      [
        "Barkod;Ürün adı;KDV oranı;Menşe ülke (KRA);Ambalaj birimi (KRA);Sınıflandırma kodu (KRA)",
        `${havluBarkod};Banyo Havlusu Pamuk;10;DE;CT;1234567890`,
      ].join("\r\n"),
    "utf8",
  );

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
  // Bağlama eyleminin kimliği (şube adımında doğrudan çağrı): derlemenin manifestinden
  let baglaEylemi: string | null = null;
  try {
    const m = JSON.parse(readFileSync(join(root, ".next/server/server-reference-manifest.json"), "utf8")) as { node: Record<string, { exportedName?: string; filename?: string }> };
    baglaEylemi = Object.entries(m.node).find(([, v]) => v.exportedName === "setBranchSettingLink" && v.filename === "src/server/actions/branch-settings.ts")?.[0] ?? null;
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
  const { ALL_BRANCHES, BRANCH_COOKIE } = await import("../src/lib/branches");
  // İçe aktarmanın kendi okuyucusu (zip sınırı + exceljs; server-only yok)
  const { xlsxOku } = await import("../src/server/tablo/xlsx-oku");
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
  /** Panel sayfası: içerik (başlık) gelene dek */
  const sayfaAc = async (sayfa: Sayfa, yol: string) => {
    await sayfa.goto(`${BASE}${yol}`, { waitUntil: "networkidle" });
    await sayfa.waitForFunction(() => !!document.querySelector("main h1") && !/Yükleniyor…/.test(document.querySelector("main")?.textContent ?? ""), undefined, { timeout: 30_000 }).catch(() => {});
  };
  const urunlerAc = (sayfa: Sayfa, ek = "") => sayfaAc(sayfa, `${LISTE}${ek}`);
  /** Ürün formu: yeni ya da ürünün sayfası */
  const formAc = async (sayfa: Sayfa, yol: string, tur: "yeni" | "duzenle") => {
    await sayfa.goto(`${BASE}${yol}`, { waitUntil: "networkidle" });
    await sayfa.waitForSelector(`[data-urun-formu='${tur}']`, { timeout: 30_000 }).catch(() => {});
  };
  /** Formun KRA durumu ve kategori ipucu. Sayfanın içinde adlı işlev yok: tsx'in `__name` sarmalayıcısı tarayıcıda tanımsız */
  const formDurumu = (sayfa: Sayfa) =>
    sayfa.evaluate(() => {
      const f = document.querySelector("[data-urun-formu]");
      const kat = f?.querySelector("[data-alan='kategoriYolu']");
      return {
        var: !!f,
        kra: !!f?.querySelector("[data-kra]"),
        kraAlani: !!f?.querySelector("[data-alan='menseUlke'], [data-alan='ambalajBirimi'], [data-alan='miktarBirimi'], [data-alan='siniflandirmaKodu']"),
        kraMetni: /KRA|Vergi dairesi/.test(f?.textContent ?? ""),
        kraDegeri: [...(f?.querySelectorAll("input") ?? [])].some((i) => i.value === "CN" || i.value === "5020230500"),
        ipucu: kat?.closest("div.flex-col")?.textContent?.replace(/\s+/g, " ").trim() ?? "",
      };
    });
  /** Seçilen ürünlerle toplu işlem penceresi */
  const topluAc = async (sayfa: Sayfa, ids: number[]) => {
    for (const id of ids) await sayfa.click(`[data-sec='${id}']`);
    await sayfa.click("[data-toplu-ac='secim']");
    await sayfa.waitForSelector("dialog[open] [data-toplu-islem]", { timeout: 15_000 });
  };
  const pencereyiKapat = async (sayfa: Sayfa) => {
    await sayfa.keyboard.press("Escape");
    await olduMu(sayfa, () => !document.querySelector("dialog[open]"), null, 10_000);
  };
  const kategoriSecili = async (sayfa: Sayfa, yol: string) => (await metinOf(sayfa, "[data-liste-toplam]")).includes(`· ${yol}`);
  /** Mal kabulün kaynağını seçer; belge numarasının yer tutucusu beklenen olana dek bekler, ekrandakini döndürür */
  const kaynakSec = async (sayfa: Sayfa, kaynak: "ithalat" | "tedarikci", beklenen: string) => {
    await sayfa.click(`[data-fis-ac-formu='mal_kabul'] input[name='kaynak'][value='${kaynak}']`);
    await sayfa.waitForSelector("#fis-belge-no", { timeout: 10_000 }).catch(() => {});
    await olduMu(sayfa, (b) => (document.querySelector("#fis-belge-no") as HTMLInputElement | null)?.placeholder === b, beklenen, 5_000);
    return ozellik(sayfa, "#fis-belge-no", "placeholder");
  };
  /** Şubeler listesinde şubenin satırı (kimliği satırın `code`'unda): satırın metni ya da null */
  const subeSatiri = (sayfa: Sayfa, id: string) =>
    sayfa.evaluate((x) => {
      const c = [...document.querySelectorAll("main li code")].find((e) => e.textContent?.trim() === x);
      return c ? (c.closest("li")?.textContent?.replace(/\s+/g, " ").trim() ?? null) : null;
    }, id);
  /** Personel belgelerinde kişinin kartı (başlığı kişinin adı): kartın metni ya da null */
  const kisiKarti = (sayfa: Sayfa, ad: string) =>
    sayfa.evaluate((x) => {
      const h = [...document.querySelectorAll("main h2")].find((e) => e.textContent?.trim() === x);
      const s = h?.closest("section");
      return s ? (s.textContent ?? "").replace(/\s+/g, " ").trim() : null;
    }, ad);
  /** Kişinin kartındaki "Belge ekle": pencerenin tür seçenekleri (değerler); pencere kapatılır */
  const belgeTurleri = async (sayfa: Sayfa, ad: string): Promise<string[]> => {
    await sayfa.evaluate((x) => {
      const h = [...document.querySelectorAll("main h2")].find((e) => e.textContent?.trim() === x);
      const b = [...(h?.closest("section")?.querySelectorAll("button") ?? [])].find((e) => e.textContent?.includes("Belge ekle"));
      b?.click();
    }, ad);
    await sayfa.waitForSelector("dialog[open] #belge-tur", { timeout: 10_000 }).catch(() => {});
    const t = (await secenekler(sayfa, "dialog[open] #belge-tur")).map(([d]) => d);
    await pencereyiKapat(sayfa);
    return t;
  };
  /** Zili açar ve liste gelene dek bekler: satırların grubu, adresi ve metni (okunamazsa null) */
  const zilSatirlari = async (sayfa: Sayfa): Promise<{ grup: string; adres: string; metin: string }[] | null> => {
    await sayfa.waitForSelector("[data-component='notification-dropdown'] button[aria-haspopup]", { state: "attached", timeout: 30_000 }).catch(() => {});
    // Görünen zil (kenar çubuğu ya da telefonun üst çubuğu; öbürü CSS ile gizli)
    await sayfa.evaluate(() => {
      const b = [...document.querySelectorAll("[data-component='notification-dropdown'] button[aria-haspopup]")].find((x) => x.getClientRects().length > 0);
      (b as HTMLButtonElement | undefined)?.click();
    });
    const geldi = await olduMu(
      sayfa,
      () => {
        const r = document.querySelector("[role='region'][aria-label='Bildirimler']");
        const d = r?.querySelector("p[aria-live]")?.textContent ?? "";
        return !!r && d !== "" && !d.includes("Yükleniyor") && !d.includes("Okunamadı");
      },
      null,
      30_000,
    );
    if (!geldi) return null;
    // Açılışta liste tazelenir (onOpen): tazelenen liste de aynı kapsamın
    await new Promise((r) => setTimeout(r, 1_500));
    return sayfa.evaluate(() =>
      [...document.querySelectorAll("[role='region'][aria-label='Bildirimler'] [role='group']")].flatMap((g) =>
        [...g.querySelectorAll("li a")].map((a) => ({ grup: g.getAttribute("aria-label") ?? "", adres: a.getAttribute("href") ?? "", metin: (a.textContent ?? "").replace(/\s+/g, " ").trim() })),
      ),
    );
  };

  // Veritabanı okumaları
  const urunOku = async (id: number) =>
    (
      await sql<{ ad: string; vergi_kodu: string | null; mense_ulke: string | null; ambalaj_birimi: string | null; miktar_birimi: string | null; siniflandirma_kodu: string | null }[]>`
        SELECT ad, vergi_kodu, mense_ulke, ambalaj_birimi, miktar_birimi, siniflandirma_kodu FROM perakende_urunler WHERE id = ${id}`
    )[0];
  const kraYerinde = (r: Record<string, unknown> | undefined) => !!r && KRA_SUTUNLARI.every((c) => r[c] === KRA_ESKI[c]);
  const kraMetni = (r: Record<string, unknown> | undefined) => (r ? KRA_SUTUNLARI.map((c) => `${c}=${r[c] ?? "∅"}`).join(", ") : "ürün yok");
  const menuHam = async (sube: string) => JSON.stringify((await sql<{ value: unknown }[]>`SELECT value FROM integration_state WHERE key = ${`pos_menu:${sube}`}`)[0]?.value ?? null);
  const tuzlaAyarlari = async () => JSON.stringify(await sql`SELECT grp, value, same_as FROM branch_settings WHERE branch_id = 'tuzla' ORDER BY grp`);
  const subeAyariGunlugu = async () => Number((await sql<{ n: string }[]>`SELECT count(*) AS n FROM activity_log WHERE branch_id IN ${sql(SUBELER)} AND action = 'Şube ayarı'`)[0]?.n ?? 0);
  const parasutBaglari = async () => Number((await sql<{ n: string }[]>`SELECT count(*) AS n FROM branch_settings WHERE grp = 'parasut' AND branch_id IN ${sql(SUBELER)} AND same_as IS NOT NULL`)[0]?.n ?? 0);

  try {
    console.log("Veri: iki mağaza (Türkiye TRY, Kenya KES), iki kişi, beş ürün (biri KRA değerli Türkiye ürünü), iki personel");
    const { k, u, havluBarkod } = await hazirla(sql);
    const tuzlaAdi = (await sql<{ name: string }[]>`SELECT name FROM branches WHERE id = 'tuzla'`)[0]?.name ?? "Tuzla";
    // Kafe Türkiye şubeleri (Tuzla, varsa Marina): Şubeler satırı ve Ayarlar özeti bugünkü gibi kalmalı
    const kafeler = await sql<{ id: string; name: string }[]>`
      SELECT id, name FROM branches WHERE kind = 'fiziksel' AND active AND coalesce(business_type, 'kafe') = 'kafe' AND coalesce(country, 'TR') = 'TR' ORDER BY sort_order, id`;
    const tuzlaMenuOnce = await menuHam("tuzla");
    const tuzlaAyarOnce = await tuzlaAyarlari();
    denetle(baglaEylemi, `bağlama eyleminin kimliği derlemede (setBranchSettingLink: ${baglaEylemi ? "var" : "yok"})`);

    sunucu = sunucuyuAc(env);
    await bekle(async () => (await fetch(`${BASE}/giris`, { redirect: "manual" })).status < 500, 90_000, "sunucu açılmadı");
    console.log(`Sunucu ${BASE}, Chromium ${tarayici.version()}`);

    // ── 1. Türkiye mağazası: ürün ekranları ───────────────────────────────────────────────────────────────────────
    console.log("1a. TRY mağaza · yönetici · 1280 px · Ürünler (kategori seçili) ve toplu işlem");
    const y = await oturumlu(k.yonetici, BILGISAYAR, TRY);
    await urunlerAc(y.sayfa, `?kategori=${encodeURIComponent("Banyo")}`);
    denetle(await kategoriSecili(y.sayfa, "Banyo"), `kategori seçili ("${await metinOf(y.sayfa, "[data-liste-toplam]")}")`);
    denetle(!(await varMi(y.sayfa, "[data-kategori-siniflandirma]")) && !/sınıflandırma kodu ata/i.test(await metinOf(y.sayfa, "main")), "kategori seçiliyken \"Bu kategoriye sınıflandırma kodu ata\" düğmesi yok");
    await duzen(y.sayfa, "Ürünler (Türkiye, kategori seçili) 1280 px", [], false);
    await topluAc(y.sayfa, [u.havlu, u.sepet]);
    const trTurler = await secenekler(y.sayfa, "dialog[open] [data-toplu-tur]");
    denetle(JSON.stringify(trTurler) === JSON.stringify(TOPLU_TR), `toplu işlemin türlerinde sınıflandırma kodu yok, "KDV oranı ata" var (${JSON.stringify(trTurler)})`);
    denetle((await degerOf(y.sayfa, "dialog[open] [data-toplu-tur]")) === "indirim", "toplu işlem indirimle açılır");
    await ekran(y.sayfa, "tr-toplu-turler-1280");
    await pencereyiKapat(y.sayfa);

    console.log("1b. Yeni ürün formu ve KRA değerli ürünün formu (1280 px)");
    await formAc(y.sayfa, `${LISTE}/yeni`, "yeni");
    let fd = await formDurumu(y.sayfa);
    denetle(fd.var && !fd.kra && !fd.kraAlani && !fd.kraMetni, `yeni ürün formunda KRA bölümü ve alanları yok (${JSON.stringify({ kra: fd.kra, alan: fd.kraAlani, metin: fd.kraMetni })})`);
    denetle(fd.ipucu.includes(KATEGORI_IPUCU_TR) && !/Bedroom/.test(fd.ipucu), `kategori ipucu Türkçe örnek ("${fd.ipucu}")`);
    await duzen(y.sayfa, "Yeni ürün formu (Türkiye) 1280 px", [], false);
    await ekran(y.sayfa, "tr-yeni-urun-1280");
    const sepetYolu = `${LISTE}/${u.sepet}`;
    await formAc(y.sayfa, sepetYolu, "duzenle");
    fd = await formDurumu(y.sayfa);
    denetle(fd.var && !fd.kra && !fd.kraAlani && !fd.kraMetni && !fd.kraDegeri, `KRA değeri kayıtlı (CN) ürünün formunda KRA bölümü, alanı ve değeri yok (${JSON.stringify(fd)})`);
    denetle(fd.ipucu.includes(KATEGORI_IPUCU_TR), "ürünün formunda da kategori ipucu Türkçe");
    await ekran(y.sayfa, "tr-kra-urunu-1280");

    console.log("1c. Ad değişir, kaydedilir: KRA değerleri yerinde; KDV oranı değişir: geçmişte \"KDV oranı\"");
    const yeniAd = "Bambu Sepet Büyük";
    await y.sayfa.fill("[data-urun-formu] [data-alan='ad']", yeniAd);
    await y.sayfa.click("[data-urun-kaydet]");
    await bekle(async () => (await urunOku(u.sepet))?.ad === yeniAd, 20_000, "ad kaydı").catch(() => {});
    let sepet = await urunOku(u.sepet);
    denetle(sepet?.ad === yeniAd, `ad kaydedildi ("${sepet?.ad}")`);
    denetle(kraYerinde(sepet), `ad değişince KRA değerleri veritabanında yerinde (${kraMetni(sepet)})`);
    denetle(sepet?.vergi_kodu === "20", `KDV oranı değişmedi (${sepet?.vergi_kodu})`);
    await formAc(y.sayfa, sepetYolu, "duzenle");
    await y.sayfa.selectOption("[data-urun-formu] [data-alan='vergiKodu']", "10");
    await y.sayfa.click("[data-urun-kaydet]");
    await bekle(async () => (await urunOku(u.sepet))?.vergi_kodu === "10", 20_000, "KDV oranı kaydı").catch(() => {});
    sepet = await urunOku(u.sepet);
    denetle(sepet?.vergi_kodu === "10", `KDV oranı %10 kaydedildi (${sepet?.vergi_kodu})`);
    denetle(kraYerinde(sepet), `KDV oranı değişince de KRA değerleri yerinde (${kraMetni(sepet)})`);
    await formAc(y.sayfa, sepetYolu, "duzenle");
    await y.sayfa.waitForSelector("[data-gecmis-satiri='guncellendi']", { timeout: 15_000 }).catch(() => {});
    const gecmis = await y.sayfa.evaluate(() =>
      [...document.querySelectorAll("[data-gecmis-satiri='guncellendi'] [data-gecmis-ayrinti]")].map((x) => x.textContent?.replace(/\s+/g, " ").trim() ?? ""),
    );
    denetle(gecmis[0] === "KDV oranı" && gecmis[1] === "ad", `ürün geçmişinde KDV oranı değişikliği "KDV oranı" diye yazılır, ad değişikliği "ad" (${JSON.stringify(gecmis)})`);
    denetle(!gecmis.some((x) => /vergi kodu/i.test(x)), "ürün geçmişinde \"vergi kodu\" yok");
    const [gecmisDb] = await sql<{ degisim: { alanlar?: string[] } }[]>`SELECT degisim FROM perakende_urun_gecmisi WHERE urun_id = ${u.sepet} ORDER BY id DESC LIMIT 1`;
    denetle(JSON.stringify(gecmisDb?.degisim?.alanlar) === JSON.stringify(["vergiKodu"]), `geçmiş satırı yalnız vergi alanını taşır, KRA alanı yok (${JSON.stringify(gecmisDb?.degisim)})`);
    const [gunluk] = await sql<{ detail: string }[]>`SELECT detail FROM activity_log WHERE branch_id = ${TRY} AND action = 'Perakende ürünü güncellendi' ORDER BY id DESC LIMIT 1`;
    denetle(gunluk?.detail.endsWith(": KDV oranı"), `işlem geçmişinde de "KDV oranı" ("${gunluk?.detail}")`);
    await ekran(y.sayfa, "tr-urun-gecmisi-1280");

    console.log("1d. 768 ve 320 px (yönetici, dokunmatik): Ürünler, toplu işlem, yeni ürün formu, KRA değerli ürünün formu");
    for (const w of [768, 320] as const) {
      const t = await oturumlu(k.yonetici, TELEFON(w, yukseklik(w)), TRY);
      await urunlerAc(t.sayfa, `?kategori=${encodeURIComponent("Banyo")}`);
      denetle((await kategoriSecili(t.sayfa, "Banyo")) && !(await varMi(t.sayfa, "[data-kategori-siniflandirma]")), `${w} px: kategori seçili, sınıflandırma kodu düğmesi yok`);
      await duzen(t.sayfa, `Ürünler (Türkiye, kategori seçili) ${w} px`, []);
      await topluAc(t.sayfa, [u.havlu, u.sepet]);
      const tt = await secenekler(t.sayfa, "dialog[open] [data-toplu-tur]");
      denetle(JSON.stringify(tt) === JSON.stringify(TOPLU_TR), `${w} px: toplu işlemde sınıflandırma kodu yok, KDV oranı var`);
      await duzen(t.sayfa, `Toplu işlem penceresi (Türkiye) ${w} px`, ["dialog[open] [data-toplu-tur]"]);
      await ekran(t.sayfa, `tr-toplu-turler-${w}`);
      await pencereyiKapat(t.sayfa);
      await formAc(t.sayfa, `${LISTE}/yeni`, "yeni");
      const yf = await formDurumu(t.sayfa);
      denetle(yf.var && !yf.kra && !yf.kraAlani && yf.ipucu.includes(KATEGORI_IPUCU_TR), `${w} px: yeni ürün formunda KRA yok, kategori ipucu Türkçe`);
      await duzen(t.sayfa, `Yeni ürün formu (Türkiye) ${w} px`, []);
      await ekran(t.sayfa, `tr-yeni-urun-${w}`);
      await formAc(t.sayfa, sepetYolu, "duzenle");
      const kf = await formDurumu(t.sayfa);
      denetle(kf.var && !kf.kra && !kf.kraAlani && !kf.kraDegeri, `${w} px: KRA değerli ürünün formunda KRA yok`);
      await duzen(t.sayfa, `KRA değerli ürünün sayfası (Türkiye) ${w} px`, []);
      await ekran(t.sayfa, `tr-kra-urunu-${w}`);
      await kapat(t);
    }

    // ── 2. Türkiye mağazası: içe aktarma ─────────────────────────────────────────────────────────────────────────
    console.log("2a. İçe aktar · kataloğu indir (.xlsx)");
    await sayfaAc(y.sayfa, ICE);
    await y.sayfa.waitForSelector("[data-ice-katalog-indir]", { timeout: 30_000 });
    denetle(!/KRA/.test(await metinOf(y.sayfa, "main")), "içe aktar ekranında KRA geçmez");
    const kat = await indir(y.sayfa, "[data-ice-katalog-indir]");
    const tablo = await xlsxOku(new Uint8Array(kat.bayt));
    if ("hata" in tablo) denetle(false, `katalog dosyası okunamadı (${JSON.stringify(tablo.hata)})`);
    else {
      const b: string[] = tablo.basliklar;
      denetle(tablo.sayfa === "Ürünler", `okunan sayfa "Ürünler" (${tablo.sayfa})`);
      denetle(!b.some((x) => /\(KRA\)|Menşe|Ambalaj|Miktar birimi|Sınıflandırma/.test(x)), `katalogda KRA sütunu yok (${JSON.stringify(b)})`);
      denetle(b.includes("KDV oranı") && !b.includes("Vergi kodu"), `vergi sütununun başlığı "KDV oranı" (${JSON.stringify(b.filter((x) => /KDV|Vergi/.test(x)))})`);
      const hucreler = JSON.stringify(tablo.satirlar);
      denetle(!hucreler.includes('"CN"') && !hucreler.includes(KRA_ESKI.siniflandirma_kodu), "KRA değerli ürünün KRA değerleri dosyada yok");
    }
    const talimat = sayfaMetni(kat.wb, "Açıklama");
    denetle(talimat.length > 100 && !/KRA/.test(talimat) && talimat.includes("KDV oranı"), `Açıklama sayfası KRA demez, "KDV oranı" der (${talimat.length} karakter)`);
    console.log(`    (bilgi) indirilen: ${kat.ad}; sayfalar ${JSON.stringify(kat.wb.worksheets.map((s) => s.name))}`);

    console.log("2b. KRA sütunlu CSV · önizleme (uygulanmaz)");
    await dosyaYukle(y.sayfa, "katalog-kra.csv", "text/csv", kraCsv(havluBarkod));
    denetle(await varMi(y.sayfa, "[data-ice-onizleme]"), `önizleme geldi${(await varMi(y.sayfa, "[data-ice-dosya-hatasi]")) ? ` (dosya hatası: ${await metinOf(y.sayfa, "[data-ice-dosya-hatasi]")})` : ""}`);
    const yokSayilan = await metinOf(y.sayfa, "[data-ice-dosya-notu='yok_sayilan_sutunlar']");
    denetle(
      yokSayilan.startsWith("Yok sayılan sütunlar:") && ["Menşe ülke (KRA)", "Ambalaj birimi (KRA)", "Sınıflandırma kodu (KRA)"].every((x) => yokSayilan.includes(x)),
      `"Yok sayılan sütunlar" notu KRA sütunlarını sayar ("${yokSayilan}")`,
    );
    denetle((await ozellik(y.sayfa, "[data-ice-sayac='guncel']", "data-n")) === "1" && (await ozellik(y.sayfa, "[data-ice-sayac='hatali']", "data-n")) === "0", "bir ürün değişecek, hatalı satır yok");
    const degisiklik = (await y.sayfa.evaluate(() => [...document.querySelectorAll("[data-ice-degisiklik]")].map((x) => x.textContent ?? "").join(" | "))).replace(/\s+/g, " ");
    denetle(!/Menşe|Ambalaj|Sınıflandırma|Vergi kodu/.test(degisiklik), `değişen alanlarda menşe ülke ve öbür KRA alanları yok ("${degisiklik.slice(0, 240)}")`);
    denetle(degisiklik.includes("Ürün adı") && degisiklik.includes("KDV oranı") && degisiklik.includes("%10"), "değişiklikte ürün adı ve \"KDV oranı … → %10\"");
    const alanlar = await metinOf(y.sayfa, "[data-ice-alanlar]");
    denetle(alanlar.includes("KDV oranı") && !/Menşe|Ambalaj|Sınıflandırma/.test(alanlar), `alan kırılımı KRA alanı saymaz ("${alanlar}")`);
    const havlu = await urunOku(u.havlu);
    denetle(havlu?.ad === "Banyo Havlusu" && havlu.mense_ulke === null && havlu.vergi_kodu === null, `önizleme veritabanını değiştirmedi (${JSON.stringify(havlu)})`);
    await duzen(y.sayfa, "İçe aktarma önizlemesi (Türkiye) 1280 px", [], false);
    await ekran(y.sayfa, "tr-ice-aktarma-kra-1280");
    {
      const t = await oturumlu(k.yonetici, TELEFON(320, 640), TRY);
      await sayfaAc(t.sayfa, ICE);
      await dosyaYukle(t.sayfa, "katalog-kra.csv", "text/csv", kraCsv(havluBarkod));
      denetle(await varMi(t.sayfa, "[data-ice-dosya-notu='yok_sayilan_sutunlar']"), "320 px: önizlemede \"Yok sayılan sütunlar\" notu");
      await duzen(t.sayfa, "İçe aktarma önizlemesi (Türkiye) 320 px", []);
      await ekran(t.sayfa, "tr-ice-aktarma-kra-320");
      await kapat(t);
    }

    // ── 3. Türkiye mağazası: mal kabul ───────────────────────────────────────────────────────────────────────────
    console.log("3. Mal kabul aç · Türkiye örnekleri · 1280 / 768 / 320 px");
    for (const w of [1280, 768, 320] as const) {
      const dokunmatik = w !== 1280;
      const t = dokunmatik ? await oturumlu(k.yonetici, TELEFON(w, yukseklik(w)), TRY) : y;
      await sayfaAc(t.sayfa, MAL_KABUL);
      await t.sayfa.waitForSelector("[data-fis-ac-formu='mal_kabul']", { timeout: 30_000 }).catch(() => {});
      const ithalat = await kaynakSec(t.sayfa, "ithalat", YER_TUTUCU.TR.ithalat);
      denetle(ithalat === YER_TUTUCU.TR.ithalat && !/KE/.test(ithalat ?? ""), `${w} px: İthalat'ta belge no örneği Türkiye'nin ("${ithalat}")`);
      await duzen(t.sayfa, `Mal kabul (Türkiye, ithalat) ${w} px`, ["#fis-belge-no"], dokunmatik);
      const sig = await yerTutucuSigar(t.sayfa, "#fis-belge-no");
      denetle(sig.gen <= sig.ic, `${w} px: örnek kutuya sığar ("${sig.metin}" ${sig.gen} px, kutu ${sig.ic} px)`);
      await ekran(t.sayfa, `tr-mal-kabul-ithalat-${w}`);
      const tedarikci = await kaynakSec(t.sayfa, "tedarikci", YER_TUTUCU.TR.tedarikci);
      denetle(tedarikci === YER_TUTUCU.TR.tedarikci && !/INV-/.test(tedarikci ?? ""), `${w} px: Tedarikçi'de fatura no örneği Türkiye'nin ("${tedarikci}")`);
      if (dokunmatik) await kapat(t);
    }

    // ── 4. Kenya mağazası (İngilizce), müdür ─────────────────────────────────────────────────────────────────────
    console.log("4a. KES mağaza · müdür · 320 px · kategori düğmesi ve toplu işlem");
    const kp = await oturumlu(k.kesMudur, TELEFON(320, 640, "en-GB"));
    await urunlerAc(kp.sayfa, `?kategori=${encodeURIComponent("Bath")}`);
    denetle(await kategoriSecili(kp.sayfa, "Bath"), `kategori seçili ("${await metinOf(kp.sayfa, "[data-liste-toplam]")}")`);
    denetle((await metinOf(kp.sayfa, "[data-kategori-siniflandirma]")) === "Set a classification code for this category", "Kenya'da kategori düğmesi var (\"Set a classification code for this category\")");
    await ingilizce(kp.sayfa, "Ürünler (Kenya, kategori seçili)");
    await duzen(kp.sayfa, "Ürünler (Kenya, kategori seçili) 320 px", []);
    await ekran(kp.sayfa, "ke-urunler-kategori-320");
    await kp.sayfa.click("[data-kategori-siniflandirma]");
    await kp.sayfa.waitForSelector("dialog[open] [data-toplu-islem]", { timeout: 15_000 }).catch(() => {});
    const keKategoriTur = await degerOf(kp.sayfa, "dialog[open] [data-toplu-tur]");
    const keTurler = await secenekler(kp.sayfa, "dialog[open] [data-toplu-tur]");
    denetle(keKategoriTur === "siniflandirma", `kategori düğmesi toplu işlemi sınıflandırma koduyla açar (${keKategoriTur})`);
    denetle(
      keTurler.some(([d, ad]) => d === "siniflandirma" && ad === "Set the classification code") && keTurler.some(([d, ad]) => d === "vergi" && ad === "Set the tax code"),
      `Kenya'nın toplu işleminde sınıflandırma kodu ve vergi kodu var (${JSON.stringify(keTurler)})`,
    );
    await ingilizce(kp.sayfa, "Toplu işlem (Kenya, sınıflandırma)");
    await duzen(kp.sayfa, "Toplu işlem penceresi (Kenya) 320 px", ["dialog[open] [data-toplu-tur]"]);
    await ekran(kp.sayfa, "ke-toplu-siniflandirma-320");
    await pencereyiKapat(kp.sayfa);
    await urunlerAc(kp.sayfa);
    await topluAc(kp.sayfa, [u.duvet]);
    const keSecimTur = (await secenekler(kp.sayfa, "dialog[open] [data-toplu-tur]")).map(([d]) => d);
    denetle(keSecimTur.includes("siniflandirma") && keSecimTur.includes("vergi"), `seçimin toplu işleminde de sınıflandırma kodu var (${JSON.stringify(keSecimTur)})`);
    await pencereyiKapat(kp.sayfa);

    console.log("4b. Yeni ürün formu (Kenya): KRA bölümü var, dört alan kaydedilir");
    await formAc(kp.sayfa, `${LISTE}/yeni`, "yeni");
    const keYeni = await formDurumu(kp.sayfa);
    denetle(keYeni.var && keYeni.kra && keYeni.kraAlani, "Kenya'nın yeni ürün formunda KRA bölümü ve alanları var");
    denetle((await metinOf(kp.sayfa, "[data-kra] summary")).startsWith("Tax authority (KRA) fields"), `KRA bölümünün başlığı ("${await metinOf(kp.sayfa, "[data-kra] summary")}")`);
    // Bölüm kapalıysa açılır (dolu bölüm açık gelir: özete tıklamak onu kapatırdı)
    if ((await ozellik(kp.sayfa, "details[data-kra]", "open")) === null) await kp.sayfa.click("details[data-kra] summary");
    await kp.sayfa.fill("[data-urun-formu] [data-alan='ad']", "Bamboo Basket");
    await kp.sayfa.fill("[data-urun-formu] [data-alan='barkod']", barkodOf("629", 750));
    await kp.sayfa.fill("[data-urun-formu] [data-alan='fiyat']", "1990");
    for (const [alan, deger] of Object.entries(KRA_KE)) await kp.sayfa.fill(`[data-urun-formu] [data-alan='${alan}']`, deger);
    await ingilizce(kp.sayfa, "Yeni ürün formu (Kenya, KRA açık)");
    await duzen(kp.sayfa, "Yeni ürün formu (Kenya, KRA açık) 320 px", []);
    await ekran(kp.sayfa, "ke-yeni-urun-kra-320");
    await kp.sayfa.click("[data-urun-kaydet]");
    await kp.sayfa.waitForURL(/\/urunler\/\d+$/, { timeout: 20_000 }).catch(() => {});
    const sepetKe = Number(/\/urunler\/(\d+)$/.exec(kp.sayfa.url())?.[1] ?? 0);
    denetle(sepetKe > 0, `Kenya ürünü kaydedildi (${kp.sayfa.url().replace(BASE, "")}${(await varMi(kp.sayfa, "[role='alert']")) ? `; uyarı: ${await metinOf(kp.sayfa, "[role='alert']")}` : ""})`);
    if (sepetKe > 0) {
      const r = await urunOku(sepetKe);
      denetle(
        r?.mense_ulke === KRA_KE.menseUlke && r.ambalaj_birimi === KRA_KE.ambalajBirimi && r.miktar_birimi === KRA_KE.miktarBirimi && r.siniflandirma_kodu === KRA_KE.siniflandirmaKodu,
        `Kenya'da dört KRA alanı veritabanında (${kraMetni(r)})`,
      );
      await kp.sayfa.waitForSelector("[data-urun-formu='duzenle']", { timeout: 20_000 }).catch(() => {});
      denetle(
        (await ozellik(kp.sayfa, "details[data-kra]", "open")) !== null && (await degerOf(kp.sayfa, "[data-urun-formu] [data-alan='menseUlke']")) === KRA_KE.menseUlke,
        "ürünün sayfasında KRA bölümü açık, menşe ülke CN",
      );
    }

    console.log("4c. Mal kabul aç (Kenya) · 320 px");
    await sayfaAc(kp.sayfa, MAL_KABUL);
    await kp.sayfa.waitForSelector("[data-fis-ac-formu='mal_kabul']", { timeout: 30_000 }).catch(() => {});
    const keIthalat = await kaynakSec(kp.sayfa, "ithalat", YER_TUTUCU.KE.ithalat);
    denetle(keIthalat === YER_TUTUCU.KE.ithalat, `İthalat'ta belge no örneği Kenya'nın ("${keIthalat}")`);
    await duzen(kp.sayfa, "Mal kabul (Kenya, ithalat) 320 px", ["#fis-belge-no"]);
    const keSig = await yerTutucuSigar(kp.sayfa, "#fis-belge-no");
    denetle(keSig.gen <= keSig.ic, `Kenya örneği kutuya sığar ("${keSig.metin}" ${keSig.gen} px, kutu ${keSig.ic} px)`);
    const keTedarikci = await kaynakSec(kp.sayfa, "tedarikci", YER_TUTUCU.KE.tedarikci);
    denetle(keTedarikci === YER_TUTUCU.KE.tedarikci, `Tedarikçi'de fatura no örneği Kenya'nın ("${keTedarikci}")`);
    await ingilizce(kp.sayfa, "Mal kabul (Kenya)");
    await ekran(kp.sayfa, "ke-mal-kabul-320");
    await kapat(kp);
    {
      console.log("4d. Kenya · müdür · 768 px");
      const t = await oturumlu(k.kesMudur, TELEFON(768, 1024, "en-GB"));
      await urunlerAc(t.sayfa, `?kategori=${encodeURIComponent("Bath")}`);
      denetle(await varMi(t.sayfa, "[data-kategori-siniflandirma]"), "768 px: Kenya'da kategori düğmesi var");
      await duzen(t.sayfa, "Ürünler (Kenya, kategori seçili) 768 px", []);
      await t.sayfa.click("[data-kategori-siniflandirma]");
      await t.sayfa.waitForSelector("dialog[open] [data-toplu-islem]", { timeout: 15_000 }).catch(() => {});
      await duzen(t.sayfa, "Toplu işlem penceresi (Kenya) 768 px", ["dialog[open] [data-toplu-tur]"]);
      await pencereyiKapat(t.sayfa);
      await formAc(t.sayfa, `${LISTE}/yeni`, "yeni");
      denetle((await formDurumu(t.sayfa)).kra, "768 px: Kenya'nın formunda KRA bölümü var");
      await duzen(t.sayfa, "Yeni ürün formu (Kenya) 768 px", []);
      await sayfaAc(t.sayfa, MAL_KABUL);
      await t.sayfa.waitForSelector("[data-fis-ac-formu='mal_kabul']", { timeout: 30_000 }).catch(() => {});
      denetle((await kaynakSec(t.sayfa, "ithalat", YER_TUTUCU.KE.ithalat)) === YER_TUTUCU.KE.ithalat, "768 px: Kenya'nın ithalat örneği");
      await duzen(t.sayfa, "Mal kabul (Kenya, ithalat) 768 px", ["#fis-belge-no"]);
      await ekran(t.sayfa, "ke-mal-kabul-768");
      await kapat(t);
    }

    // ── 5. Şube tarafı (yönetici, 1280 px) ───────────────────────────────────────────────────────────────────────
    console.log("5a. Şubeler listesi (Tümü)");
    const a = await oturumlu(k.yonetici, BILGISAYAR, ALL_BRANCHES);
    await sayfaAc(a.sayfa, "/panel/subeler");
    const keSatir = await subeSatiri(a.sayfa, KES);
    denetle(keSatir !== null && keSatir.includes("Alıcılar:") && !keSatir.includes("Paraşüt"), `Kenya mağazasının satırında Paraşüt çipi yok, Alıcılar çipi var ("${keSatir}")`);
    const trSatir = await subeSatiri(a.sayfa, TRY);
    denetle(trSatir?.includes("Paraşüt: Kendi ayarı"), `Türkiye mağazasının satırında Paraşüt çipi ("${trSatir}")`);
    for (const kf of kafeler) {
      const s = await subeSatiri(a.sayfa, kf.id);
      denetle(s?.includes("Paraşüt: ") && s.includes("Alıcılar: "), `kafe ${kf.name}: Paraşüt ve Alıcılar çipleri yerinde ("${s}")`);
    }
    const tuzlaSatir = await subeSatiri(a.sayfa, "tuzla");
    denetle(tuzlaSatir?.includes("Paraşüt: Kendi ayarı") && tuzlaSatir.includes("Alıcılar: Kendi ayarı"), `Tuzla'nın satırı bugünkü gibi (Paraşüt ve Alıcılar kendi ayarı)`);
    await duzen(a.sayfa, "Şubeler 1280 px", [], false);
    await ekran(a.sayfa, "subeler-1280");

    console.log("5b. Ayarlar › Şube ayarları özeti (Tümü)");
    await sayfaAc(a.sayfa, "/panel/ayarlar");
    await a.sayfa.waitForSelector("#sube-ayarlari", { timeout: 30_000 }).catch(() => {});
    const ozet = await metinOf(a.sayfa, "#sube-ayarlari h2");
    /** Özetin şubeye düşen parçası ("Ad: rapor alıcıları kendi, …"; parçalar " · " ile) */
    const parca = (ad: string) => {
      const p = ozet.split(" · ").find((x) => x.includes(`${ad}: `));
      return p ? p.slice(p.indexOf(`${ad}: `) + ad.length + 2) : null;
    };
    const keOzet = parca(KES_ADI);
    denetle(keOzet !== null && keOzet.includes("rapor alıcıları") && !/Paraşüt|komisyon/.test(keOzet), `Kenya mağazasının özetinde Paraşüt ve komisyon yok ("${keOzet}")`);
    const trOzet = parca(TRY_ADI);
    denetle(trOzet?.includes("Paraşüt kendi hesabı") && !trOzet.includes("komisyon"), `Türkiye mağazasının özetinde Paraşüt var, komisyon yok (komisyon kafede; "${trOzet}")`);
    const tuzlaOzet = parca(tuzlaAdi);
    denetle(tuzlaOzet?.startsWith("rapor alıcıları kendi, Paraşüt kendi hesabı, komisyon kendi, takvim kendi"), `Tuzla'nın özeti bugünkü gibi ("${tuzlaOzet}")`);
    for (const kf of kafeler.filter((x) => x.id !== "tuzla")) {
      const p = parca(kf.name);
      denetle(p?.includes("Paraşüt ") && p.includes("komisyon "), `kafe ${kf.name}: özette Paraşüt ve komisyon yerinde ("${p}")`);
    }
    await duzen(a.sayfa, "Ayarlar 1280 px", [], false);

    console.log("5c. Şube ayarları · Paraşüt kartı ve bağlama hedefleri");
    await sayfaAc(a.sayfa, `/panel/subeler/${KES}`);
    const keAyar = await metinOf(a.sayfa, "main");
    denetle(keAyar.length > 200 && !(await varMi(a.sayfa, "#parasut")) && !keAyar.includes("Paraşüt hesabı"), "Kenya mağazasının Şube ayarları'nda Paraşüt kartı (ve bağlama hedefi) yok");
    await sayfaAc(a.sayfa, `/panel/subeler/${TRY}`);
    await a.sayfa.waitForSelector("#parasut", { timeout: 30_000 }).catch(() => {});
    const pk = await metinOf(a.sayfa, "#parasut");
    denetle(pk.length > 0 && !pk.includes(KES_ADI), `Türkiye mağazasının Paraşüt kartında Kenya mağazası yok ("${pk.slice(0, 160)}")`);
    if (pk.includes("Diğer şubeyle aynı")) {
      // Birden çok hedef: seçim onay penceresinde; pencere onaylanmadan kapatılır
      await a.sayfa.click("#parasut [role='switch']");
      await a.sayfa.waitForSelector("#parasut-hedef", { timeout: 10_000 }).catch(() => {});
      const hedefler = (await secenekler(a.sayfa, "#parasut-hedef")).map(([d]) => d);
      denetle(!hedefler.includes(KES) && hedefler.includes("tuzla"), `Paraşüt hedeflerinde Kenya mağazası yok, Tuzla var (${JSON.stringify(hedefler)})`);
      await pencereyiKapat(a.sayfa);
    } else {
      denetle(pk.includes(`${tuzlaAdi} ile aynı`), `tek Paraşüt hedefi ${tuzlaAdi} ("${tuzlaAdi} ile aynı")`);
    }
    await ekran(a.sayfa, "tr-sube-ayarlari-parasut-1280");
    // Bağlama eylemi doğrudan (eski sekme, elle istek): iki yönde de ret, veritabanı ve işlem geçmişi değişmez
    if (baglaEylemi) {
      const gOnce = await subeAyariGunlugu();
      const cagir = (girdi: Record<string, unknown>) =>
        a.sayfa.evaluate(
          async ([id, yol, g]) => {
            const r = await fetch(yol, { method: "POST", headers: { "Next-Action": id, "Content-Type": "text/plain;charset=UTF-8", Accept: "text/x-component" }, body: JSON.stringify([g]) });
            return { durum: r.status, metin: (await r.text()).slice(0, 4000) };
          },
          [baglaEylemi!, `/panel/subeler/${TRY}`, girdi] as [string, string, Record<string, unknown>],
        );
      const ret = `${KES_ADI} şubesinde Paraşüt kullanılmıyor`;
      const r1 = await cagir({ branchId: KES, group: "parasut", sameAs: "tuzla" });
      denetle(r1.metin.includes(ret), `Kenya mağazası → Tuzla Paraşüt bağı reddedildi (${r1.durum}; "${/[^"]*Paraşüt kullanılmıyor[^"]*/.exec(r1.metin)?.[0] ?? r1.metin.slice(0, 160)}")`);
      const r2 = await cagir({ branchId: TRY, group: "parasut", sameAs: KES });
      denetle(r2.metin.includes(ret), `Türkiye mağazası → Kenya mağazası Paraşüt bağı reddedildi (${r2.durum}; "${/[^"]*Paraşüt kullanılmıyor[^"]*/.exec(r2.metin)?.[0] ?? r2.metin.slice(0, 160)}")`);
      denetle((await parasutBaglari()) === 0 && (await subeAyariGunlugu()) === gOnce, "Paraşüt bağı yazılmadı, işlem geçmişine satır düşmedi");
    }
    await kapat(a);

    console.log("5d. Zil · Kenya mağazası seçili / Tuzla seçili");
    {
      const z = await oturumlu(k.yonetici, BILGISAYAR, KES);
      await sayfaAc(z.sayfa, "/panel/subeler");
      const satirlar = await zilSatirlari(z.sayfa);
      denetle(satirlar !== null, "zil okundu (Kenya mağazası seçili)");
      const kasa = (satirlar ?? []).filter((r) => r.grup === "Kasa" || r.adres.startsWith("/panel/kasa?gun="));
      denetle(satirlar !== null && kasa.length === 0, `Kenya mağazası seçiliyken zilde kasa raporu satırı yok (${JSON.stringify(kasa.map((r) => r.metin))})`);
      await ekran(z.sayfa, "ke-zil-1280");
      await kapat(z);
    }
    {
      const z = await oturumlu(k.yonetici, BILGISAYAR, "tuzla");
      await sayfaAc(z.sayfa, "/panel/subeler");
      const satirlar = await zilSatirlari(z.sayfa);
      const [rapor] = await sql<{ n: string }[]>`SELECT count(*) AS n FROM cash_reports WHERE branch_id = 'tuzla' AND date >= to_char(now() - interval '3 days', 'YYYY-MM-DD')`;
      const kasa = (satirlar ?? []).filter((r) => r.adres.startsWith("/panel/kasa?gun="));
      if (Number(rapor?.n ?? 0) === 0)
        denetle(kasa.some((r) => /kasa raporu girilmedi|kasa sayılmadı/i.test(r.metin)), `Tuzla seçiliyken zilde dünkü kasa satırı bugünkü gibi (${JSON.stringify(kasa.map((r) => r.metin))})`);
      else console.log(`    (bilgi) Tuzla'nın son günlerde kasa raporu var: kasa satırları ${JSON.stringify(kasa.map((r) => r.metin))}`);
      await kapat(z);
    }

    console.log("5e. Personel belgeleri · Kenya mağazası seçili / Tümü");
    {
      const d = await oturumlu(k.yonetici, BILGISAYAR, KES);
      await sayfaAc(d.sayfa, BELGELER);
      const m = await metinOf(d.sayfa, "main");
      denetle(m.includes(BELGE_ACIKLAMASI_YURT_DISI), "Kenya mağazası seçiliyken açıklama SGK'yı anmaz");
      denetle(m.includes(EKSIK_ALT_METNI_YURT_DISI) && !m.includes("SGK girilmemiş"), `"Belgesi eksik kişi" alt metni SGK'sız ("${EKSIK_ALT_METNI_YURT_DISI}")`);
      const kart = await kisiKarti(d.sayfa, KISI_KE);
      denetle(kart?.includes("Eksik: Hijyen eğitimi, Sağlık raporu") && !kart.includes("SGK"), `Kenya mağazasının kişisinde SGK işe giriş eksik sayılmaz ("${kart}")`);
      const turler = await belgeTurleri(d.sayfa, KISI_KE);
      denetle(turler.length > 0 && !turler.includes("sgk"), `Kenya mağazasının kişisinin yeni belgesinde SGK seçeneği yok (${JSON.stringify(turler)})`);
      await duzen(d.sayfa, "Personel belgeleri (Kenya mağazası) 1280 px", [], false);
      await ekran(d.sayfa, "ke-personel-belgeleri-1280");
      await kapat(d);
    }
    {
      const d = await oturumlu(k.yonetici, BILGISAYAR, ALL_BRANCHES);
      await sayfaAc(d.sayfa, BELGELER);
      const keKart = await kisiKarti(d.sayfa, KISI_KE);
      const trKart = await kisiKarti(d.sayfa, KISI_TR);
      denetle(keKart !== null && !keKart.includes("SGK"), `Tümü: Kenya mağazasının kişisinde SGK eksik sayılmaz ("${keKart}")`);
      denetle(trKart?.includes("SGK işe giriş"), `Tümü: Türkiye mağazasının kişisinde SGK işe giriş eksik ("${trKart}")`);
      const trTurler2 = await belgeTurleri(d.sayfa, KISI_TR);
      denetle(trTurler2.includes("sgk"), `Türkiye mağazasının kişisinin yeni belgesinde SGK seçeneği var (${JSON.stringify(trTurler2)})`);
      const keTurler2 = await belgeTurleri(d.sayfa, KISI_KE);
      denetle(keTurler2.length > 0 && !keTurler2.includes("sgk"), `Tümü: Kenya mağazasının kişisinde SGK seçeneği yok (${JSON.stringify(keTurler2)})`);
      await kapat(d);
    }

    // ── 6. Kafe Tuzla ────────────────────────────────────────────────────────────────────────────────────────────
    console.log("6. Kafe Tuzla · yönetici · 1280 px · mağaza ekranları");
    const ty = await oturumlu(k.yonetici, BILGISAYAR, "tuzla");
    for (const [yol, cumle, ad] of [
      [LISTE, KAFE_URUN, "Ürünler"],
      [ICE, KAFE_URUN, "İçe aktar"],
      [MAL_KABUL, KAFE_MAL_KABUL, "Mal kabul aç"],
    ] as const) {
      await sayfaAc(ty.sayfa, yol);
      const m = await metinOf(ty.sayfa, "main");
      denetle(m.includes(cumle), `Tuzla: ${ad} kafe cümlesi ("${m.slice(0, 140)}")`);
      denetle(!(await varMi(ty.sayfa, "[data-urun-formu], [data-fis-ac-formu], [data-ice-aktarma], [data-kra]")), `Tuzla: ${ad} ekranında mağaza formu yok`);
    }
    await duzen(ty.sayfa, "Tuzla mağaza ekranı 1280 px", [], false);
    await ekran(ty.sayfa, "tuzla-mal-kabul-1280");
    await kapat(ty);
    denetle((await tuzlaAyarlari()) === tuzlaAyarOnce, "Tuzla'nın şube ayarları deneme boyunca değişmedi");
    denetle((await menuHam("tuzla")) === tuzlaMenuOnce, "Tuzla'nın menü işareti deneme boyunca oynamadı");
    denetle(kraYerinde(await urunOku(u.sepet)), "deneme sonunda Türkiye ürününün KRA değerleri yerinde (veri kaybı yok)");

    // ── 7. Düzen (1280 px) ───────────────────────────────────────────────────────────────────────────────────────
    console.log("7. Düzen · 1280 px");
    await urunlerAc(y.sayfa);
    await duzen(y.sayfa, "Ürünler (Türkiye) 1280 px", [], false);
    await formAc(y.sayfa, sepetYolu, "duzenle");
    await duzen(y.sayfa, "KRA değerli ürünün sayfası (Türkiye) 1280 px", [], false);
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
