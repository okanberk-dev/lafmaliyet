/**
 * Depodaki malı bölümlere hızlı ayırmanın tarayıcı denemesi (docs/MAGAZA-STOK.md §16 › Hızlı ayırma). Derlenmiş panel kendi portunda;
 * biri 3.000 bölümsüz ürünlü İngilizce, biri küçük Türkçe iki deneme mağazası. Okuyucu klavyeyle öykünülür.
 *
 * 1. Müdür (360 px) on bölümü tek seferde üretip açar, "Place products" ile taşımaya geçer.
 * 2. Personel (360 px): bir okutma ürünün hepsini seçer, ikinci okutma ve adet kutusundayken okutma adedi değiştirmez; "1 piece".
 *    Nereye değişince sorulur, taşınıp geçilir. Başka bölümde duran ürün okutulunca buraya alınır.
 * 3. Yarım kalan seçim sayfa yenilenince sorulur; Taşı'ya iki kez dokunmak bir kez taşır; yanıtı kaybolan taşıma bir kez yazılır.
 * 4. Müdür (1280 px): eşanlamlı arama, görünenlerin hepsi, geri alma, raf notu süzgeci, birden çok yerde sayılan ürün, raf notundan
 *    bölüm, geçmiş taşımalar (bölümün yeni adıyla), ürünün sayfasından taşıma.
 * 5. Yönetici (1280 px) aynı ekranları görür. Depoda sayım açıkken üç kişi de taşıyamaz; personelin gördüğü yerde adet yok.
 * 6. Türkçe mağaza (360 ve 1280 px).
 * Sonda deponun toplamı, belgeler, okutmalar, satırlar ve özet başlangıçtakinin aynısı. Her ekranda yatay taşma yok, telefonda
 * düğmeler en az 44 px, İngilizce mağazada Türkçe harf yok.
 *
 *   NODE_PATH=<playwright'ın node_modules'ünün üst klasörü> E2E_DATABASE_URL=postgres://localhost/<göçleri uygulanmış db> \
 *     npx tsx scripts/magaza-bolum-ayirma-e2e.ts
 *
 * Önce `next build`. Seçenekler: E2E_PORT (3932), E2E_EKRAN (görüntü klasörü), E2E_KANAL=chrome.
 */

import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import postgres from "postgres";

import { yalnizBuAdres } from "../src/server/db/adres";
import { ASIL_EPOSTA, sunucuAc, sunucuKapat, tarayiciAc, type Baglam, type Sayfa as OrtakSayfa } from "./dil-e2e-ortak";
import { isLocalDbUrl } from "./test-db";

const DB_URL = process.env.E2E_DATABASE_URL?.trim() ?? "";
const PORT = Number(process.env.E2E_PORT ?? 3932);
const BASE = `http://localhost:${PORT}`;
const EKRAN = process.env.E2E_EKRAN?.trim() || null;
const EN = "e2e-ayirma";
const TR = "e2e-ayirma-tr";
const URUN_SAYISI = 3_000;
const TASIMA = "/panel/magaza/bolumler-arasi";
const BOLUMLER = "/panel/magaza/bolumler";

interface Sayfa extends OrtakSayfa {
  keyboard: { press(k: string): Promise<void>; type(t: string, o?: { delay?: number }): Promise<void> };
  route(url: string, f: (r: { request(): { method(): string; postData(): string | null }; continue(): Promise<void>; fetch(): Promise<unknown>; abort(): Promise<void> }) => Promise<void>): Promise<void>;
  unroute(url: string): Promise<void>;
}
type Rol = "admin" | "manager" | "staff";
interface Kisi {
  id: number;
  name: string;
  role: Rol;
  branchId: string | null;
  sv: number;
}

const hatalar: string[] = [];
function denetle(kosul: unknown, metin: string): void {
  console.log(`  ${kosul ? "✓" : "✗"} ${metin}`);
  if (!kosul) hatalar.push(metin);
}
async function bekle(kosul: () => Promise<boolean>, ad: string, ms = 15_000): Promise<void> {
  const son = Date.now() + ms;
  while (Date.now() < son) {
    if (await kosul().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Beklenen olmadı: ${ad}`);
}
const kodOf = (i: number) => String(6_291_000_000_000 + i);

const TURLER = ["Duvet Cover", "Cushion", "Vase", "Candle", "Basket", "Mirror", "Bath Mat", "Lamp", "Tray", "Curtain"];
const RENKLER = ["Beige", "Grey", "Navy", "Rose", "Olive", "White"];
/** 7. ürün eşanlamlıyla bulunur: adı Türkçe (tedarikçinin yazdığı gibi), aranan İngilizce */
const ENGLISH = Array.from({ length: URUN_SAYISI }, (_, i) => (i === 7 ? "Banyo Havlusu Grey" : `${TURLER[i % TURLER.length]} ${RENKLER[i % RENKLER.length]} ${i + 1}`));
const TURKCE = ["Nevresim takımı bej", "Kırlent gri", "Vazo", "Mum", "Hasır sepet", "Ayna", "Banyo paspası", "Masa lambası", "Tepsi", "Perde"];

async function sil(sql: postgres.Sql, sube: string) {
  const belgeler = sql`SELECT id FROM magaza_stok_belgeleri WHERE branch_id = ${sube}`;
  await sql`DELETE FROM magaza_stok_bolum_hareketleri WHERE branch_id = ${sube}`;
  await sql`DELETE FROM magaza_stok_cihazlari WHERE belge_id IN (${belgeler})`;
  await sql`DELETE FROM magaza_stok_belge_satirlari WHERE belge_id IN (${belgeler})`;
  await sql`DELETE FROM magaza_stok_okutmalari WHERE belge_id IN (${belgeler})`;
  await sql`DELETE FROM magaza_stok_raf_kayitlari WHERE branch_id = ${sube}`;
  await sql`DELETE FROM magaza_stok_belgeleri WHERE branch_id = ${sube}`;
  await sql`DELETE FROM magaza_depo_bolumleri WHERE branch_id = ${sube}`;
  await sql`DELETE FROM magaza_depolari WHERE branch_id = ${sube}`;
  await sql`DELETE FROM magaza_stok_ozetleri WHERE branch_id = ${sube}`;
  await sql`DELETE FROM perakende_urunler WHERE branch_id = ${sube}`;
}

/** Mağaza: ürünler, bir depo, kasanın bildirdiği stok (hepsi bölümsüz) ve depoda uygulanmış bir sayım; okutmaların raf notu vardır */
async function magaza(sql: postgres.Sql, id: string, ad: string, dil: "en" | "tr", adlar: readonly string[], sira: number) {
  await sil(sql, id);
  await sql`DELETE FROM users WHERE branch_id = ${id}`;
  await sql`DELETE FROM branches WHERE id = ${id}`;
  await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order, country, currency, business_type, sector, locale, features)
            VALUES (${id}, ${ad}, 'fiziksel', 'asilpos', true, ${sira}, ${dil === "en" ? "KE" : "TR"}, ${dil === "en" ? "KES" : "TRY"}, 'perakende', 'ev_yasam', ${dil}, ${sql.array(["barkod", "varyant", "stok", "malkabul", "sayim", "icdepo"])})`;
  await sql`INSERT INTO integration_state (key, value) VALUES (${`pos_kasa_stok:${id}`}, ${sql.json({ seviye: 3, at: new Date().toISOString() })}) ON CONFLICT (key) DO UPDATE SET value = excluded.value`;
  const taban = dil === "en" ? 0 : 500_000;
  const kisi = async (name: string, eposta: string, role: Rol, branchId: string | null): Promise<Kisi> => {
    const [r] = await sql<{ id: number; session_version: number }[]>`INSERT INTO users (name, email, role, branch_id, password_hash) VALUES (${name}, ${eposta}, ${role}, ${branchId}, 'x')
      ON CONFLICT (email) DO UPDATE SET name = excluded.name, role = excluded.role, branch_id = excluded.branch_id, active = true RETURNING id, session_version`;
    return { id: r.id, name, role, branchId, sv: r.session_version };
  };
  const urunler = (
    await sql<{ id: number }[]>`INSERT INTO perakende_urunler (branch_id, ad, barkod, kategori_yolu, satis_birimi, fiyat)
      SELECT ${id}, x.ad, x.barkod, x.kategori, 'adet', 100000 + x.sira
      FROM jsonb_to_recordset(${sql.json(adlar.map((x, i) => ({ sira: i, ad: x, barkod: kodOf(taban + i), kategori: i % 2 ? "Living" : "Bedroom" })))}) AS x(sira int, ad text, barkod text, kategori text) ORDER BY x.sira RETURNING id`
  ).map((x) => x.id);
  const [{ id: depoHam }] = await sql<{ id: number }[]>`INSERT INTO magaza_depolari (branch_id, ad) VALUES (${id}, ${dil === "en" ? "Back room" : "Arka depo"}) RETURNING id`;
  const depo = Number(depoHam);
  const adet = (i: number) => 3 + (i % 17);
  await sql`INSERT INTO magaza_stok_ozetleri (branch_id, egitim, an, neden, bakiyeler, depo_bakiyeleri, kasa_kimligi, anahtar)
            VALUES (${id}, false, now(), 'belge', ${sql.json(urunler.map((u, i) => [u, adet(i) + 2]))}, ${sql.json(urunler.map((u, i) => [depo, u, adet(i)]))}, ${`KASA-${id}`}, ${randomUUID()})`;
  const mudur = await kisi(dil === "en" ? "Wanjiru" : "Deniz", `${id}-mudur@ornek.test`, "manager", id);
  const personel = await kisi(dil === "en" ? "Otieno" : "Ekin", `${id}-personel@ornek.test`, "staff", id);
  // Uygulanmış depo sayımı: Z1 rafında dört ürün, iki yerde sayılan bir ürün, rafsız bir ürün
  const [{ id: sayim }] = await sql<{ id: number }[]>`INSERT INTO magaza_stok_belgeleri (branch_id, tur, kapsam, durum, surum, egitim, depo_id, acan_id, onaylandi_at, uygulandi_at)
    VALUES (${id}, 'sayim', 'tam', 'uygulandi', 1, false, ${depo}, ${personel.id}, now() - interval '2 days', now() - interval '2 days') RETURNING id`;
  const z1 = dil === "en" ? "Shelf Z1" : "Raf Z1";
  const z2 = dil === "en" ? "Shelf Z2" : "Raf Z2";
  const okutmalar: [number, number, string | null][] = [[2, 6, z1], [3, 6, z1], [4, 7, z1.toUpperCase()], [5, 2, z1], [6, 4, z1], [6, 5, z2], [8, 4, null]];
  for (const [i, n, raf] of okutmalar) {
    const an = new Date(Date.now() - 50 * 3_600_000);
    await sql`INSERT INTO magaza_stok_okutmalari (id, belge_id, urun_id, adet, bolum, cihaz, kisi_id, zaman, istemci_zamani) VALUES (${randomUUID()}, ${sayim}, ${urunler[i]}, ${n}, ${raf}, 'telefon-e2e', ${personel.id}, ${an}, ${an})`;
  }
  for (const i of new Set(okutmalar.map((x) => x[0])))
    await sql`INSERT INTO magaza_stok_belge_satirlari (belge_id, urun_id, sayilan) VALUES (${sayim}, ${urunler[i]}, ${okutmalar.filter((x) => x[0] === i).reduce((t, x) => t + x[1], 0)})`;
  return { sube: id, urunler, depo, adet, mudur, personel, taban };
}

const metin = (s: Sayfa, q: string) => s.evaluate<string>(`document.querySelector(${JSON.stringify(q)})?.textContent ?? ""`);
const varMi = (s: Sayfa, q: string) => s.evaluate<boolean>(`!!document.querySelector(${JSON.stringify(q)})`);
const oz = (s: Sayfa, q: string, a: string) => s.evaluate<string | null>(`document.querySelector(${JSON.stringify(q)})?.getAttribute(${JSON.stringify(a)}) ?? null`);
const birak = (s: Sayfa) => s.evaluate<void>("document.activeElement?.blur()");
const deger = (s: Sayfa, q: string) => s.evaluate<string>(`document.querySelector(${JSON.stringify(q)})?.value ?? ""`);
const okut = async (s: Sayfa, kod: string) => {
  await s.keyboard.type(kod, { delay: 4 });
  await s.keyboard.press("Enter");
};

async function main() {
  if (!isLocalDbUrl(DB_URL)) {
    console.error("E2E_DATABASE_URL bu bilgisayardaki, göçleri uygulanmış bir Postgres olmalı: deneme şube, kişi ve ürün yazar.");
    process.exit(2);
  }
  if (EKRAN) mkdirSync(EKRAN, { recursive: true });
  // Oturum imzası: sunucuyla aynı (rastgele, yazdırılmaz) anahtar
  const AUTH_SECRET = randomBytes(36).toString("base64url");
  Object.assign(process.env, { AUTH_SECRET, NODE_ENV: "production", ...yalnizBuAdres(DB_URL) });
  const req = createRequire(join(process.cwd(), "scripts/x.js"));
  const sOnly = req.resolve("server-only");
  req.cache[sOnly] = { id: sOnly, filename: sOnly, loaded: true, exports: {} } as unknown as NodeJS.Module;
  const session = await import("../src/server/auth/session");
  const belge = await import("../src/server/perakende/stok-belgesi");
  const sql = postgres(DB_URL, { max: 2, onnotice: () => {} });
  const tarayici = await tarayiciAc();
  let sunucu: Awaited<ReturnType<typeof sunucuAc>> | null = null;

  const ac = async (k: Kisi, sube: string, genislik: number): Promise<{ s: Sayfa; baglam: Baglam }> => {
    const telefon = genislik < 768;
    const baglam = await tarayici.newContext({ viewport: { width: genislik, height: telefon ? 740 : 900 }, ...(telefon ? { deviceScaleFactor: 2, isMobile: true, hasTouch: true } : {}), locale: "en-GB" });
    const guvenli = session.SESSION_COOKIE.startsWith("__Host-");
    const url = guvenli ? BASE.replace(/^http:/, "https:") : BASE;
    await baglam.addCookies([
      { name: session.SESSION_COOKIE, value: await session.signSession({ sub: String(k.id), name: k.name, role: k.role, sv: k.sv }), url, httpOnly: true, secure: guvenli, sameSite: "Lax" },
      { name: "laf_sube", value: sube, url: BASE, sameSite: "Lax" },
    ]);
    const s = (await baglam.newPage()) as Sayfa;
    s.on("pageerror", (e) => hatalar.push(`sayfa hatası (${k.name}): ${e.message}`));
    return { s, baglam };
  };
  const ekran = async (s: Sayfa, ad: string, tam = false) => {
    await new Promise((r) => setTimeout(r, 300));
    if (EKRAN) await s.screenshot({ path: join(EKRAN, `${ad}.png`), fullPage: tam });
  };
  const duzen = async (s: Sayfa, ad: string, alan: string, turkce = false) => {
    const d = await s.evaluate<{ sw: number; cw: number }>("({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })");
    denetle(d.sw <= d.cw, `${ad}: yatay taşma yok (${d.sw} / ${d.cw} px)`);
    if (d.cw < 768) {
      const kucuk = await s.evaluate<string[]>(`[...document.querySelectorAll(${JSON.stringify(`${alan} button, ${alan} a, ${alan} select, ${alan} summary, ${alan} input:not([type=checkbox]), ${alan} textarea`)})].flatMap((e) => {
        const k = e.getBoundingClientRect();
        return k.width > 0 && k.height > 0 && (k.height < 43.5 || k.width < 43.5) ? [(e.getAttribute("aria-label") ?? e.textContent ?? e.tagName).trim().slice(0, 30) + " " + Math.round(k.width) + "x" + Math.round(k.height)] : [];
      })`);
      denetle(!kucuk.length, `${ad}: hedefler en az 44 px${kucuk.length ? ` (${kucuk.slice(0, 5).join(", ")})` : ""}`);
    }
    const m = await metin(s, alan);
    if (!turkce) denetle(m.length > 0 && !/[çğışöüÇĞİŞÖÜ]/.test(m), `${ad}: Türkçe harf yok`);
  };
  const git = async (s: Sayfa, yol: string) => void (await s.goto(`${BASE}${yol}`, { waitUntil: "networkidle" }));
  const listeHazir = (s: Sayfa) => s.waitForSelector("[data-bolumler-arasi][data-hazir] [data-tasima-urunu]", { timeout: 20_000 });
  const defter = async (urun: number) =>
    JSON.stringify((await sql<{ ad: string; n: number }[]>`SELECT b.ad, sum(h.miktar)::int AS n FROM magaza_stok_bolum_hareketleri h JOIN magaza_depo_bolumleri b ON b.id = h.bolum_id WHERE h.urun_id = ${urun} GROUP BY b.ad HAVING sum(h.miktar) <> 0 ORDER BY b.ad`).map((x) => `${x.ad} ${x.n}`));
  const hareket = async (sube: string) => (await sql<{ n: number }[]>`SELECT count(DISTINCT islem_id)::int AS n FROM magaza_stok_bolum_hareketleri WHERE branch_id = ${sube}`)[0].n;
  /** Taşımanın dokunmaması gerekenler: özet, belgeler, satırlar, okutmalar */
  const sabit = async () =>
    JSON.stringify(
      await sql`SELECT (SELECT md5(string_agg(o::text, '|' ORDER BY o.branch_id, o.egitim)) FROM magaza_stok_ozetleri o WHERE branch_id IN (${EN}, ${TR})) AS ozet,
        (SELECT md5(string_agg(b::text, '|' ORDER BY b.id)) FROM magaza_stok_belgeleri b WHERE branch_id IN (${EN}, ${TR}) AND durum <> 'iptal') AS belge,
        (SELECT md5(string_agg(x::text, '|' ORDER BY x.belge_id, x.urun_id)) FROM magaza_stok_belge_satirlari x JOIN magaza_stok_belgeleri b ON b.id = x.belge_id WHERE branch_id IN (${EN}, ${TR})) AS satir,
        (SELECT md5(string_agg(x::text, '|' ORDER BY x.id)) FROM magaza_stok_okutmalari x JOIN magaza_stok_belgeleri b ON b.id = x.belge_id WHERE branch_id IN (${EN}, ${TR})) AS okutma`,
    );
  const urunQ = (id: number) => `[data-tasima-urunu='${id}']`;
  /** Taşıma bitti ve liste yeni stokla geldi: o ana kadar okutulan ürün eklenmez, hata sesi verir */
  const listeTaze = async (s: Sayfa) => {
    await s.waitForSelector("[data-tasima-bilgisi]", { timeout: 15_000 });
    await bekle(async () => !(await varMi(s, "[data-tasima-listesi][aria-busy]")), "liste yenilendi");
  };
  const hazirDugme = (s: Sayfa) => s.waitForSelector("[data-tasi]:not([disabled])", { timeout: 15_000 });

  try {
    const v = await magaza(sql, EN, "Kilimani E2E", "en", ENGLISH, 61);
    const t = await magaza(sql, TR, "Deneme mağazası E2E", "tr", TURKCE, 62);
    const [a] = await sql<{ id: number; session_version: number }[]>`INSERT INTO users (name, email, role, password_hash) VALUES ('Owner E2E', ${ASIL_EPOSTA}, 'admin', 'x')
      ON CONFLICT (email) DO UPDATE SET role = 'admin', branch_id = NULL, active = true, locale = NULL RETURNING id, session_version`;
    const yonetici: Kisi = { id: a.id, name: "Owner E2E", role: "admin", branchId: null, sv: a.session_version };
    const once = await sabit();
    sunucu = await sunucuAc(process.cwd(), PORT, DB_URL, AUTH_SECRET);

    console.log("\nMüdür, 360 px: on bölüm tek seferde");
    const mt = await ac(v.mudur, EN, 360);
    await git(mt.s, `${BOLUMLER}?yer=${v.depo}`);
    await mt.s.waitForSelector("[data-raf-notlari]", { timeout: 20_000 });
    await ekran(mt.s, "en-360-bolumler-bos", true);
    await duzen(mt.s, "Boş bölüm sayfası 360 px", "main");
    await mt.s.click("[data-toplu-ac]");
    await mt.s.fill("[data-numara='bas']", "Shelf A");
    await mt.s.fill("[data-numara='son']", "10");
    await mt.s.click("[data-numarali-ekle='10']");
    await ekran(mt.s, "en-360-toplu", true);
    await duzen(mt.s, "Toplu ekleme 360 px", "[data-toplu-bolum]");
    await mt.s.click("[data-toplu-kaydet='10']");
    await mt.s.waitForSelector("[data-toplu-acilan='10']", { timeout: 15_000 });
    await bekle(async () => (await mt.s.evaluate<number>("document.querySelectorAll('[data-depo-bolumu]').length")) === 10, "on bölüm listede");
    await ekran(mt.s, "en-360-bolumler", true);
    await duzen(mt.s, "On bölümlü sayfa 360 px", "main");
    const bolum = Object.fromEntries((await sql<{ id: number; ad: string }[]>`SELECT id::int AS id, ad FROM magaza_depo_bolumleri WHERE depo_id = ${v.depo}`).map((x) => [x.ad, Number(x.id)]));
    denetle(Object.keys(bolum).length === 10 && bolum["Shelf A10"], "on bölüm bir kez açıldı");
    const basla = Date.now();
    await mt.s.click("[data-toplu-yerlestir]");
    await listeHazir(mt.s);
    denetle((await deger(mt.s, "[data-tasima-yeri='nereye']")) === String(bolum["Shelf A1"]) && (await oz(mt.s, "[data-tasima-listesi]", "data-tasima-listesi")) === String(URUN_SAYISI), `"Place products" taşımayı Bölümsüz'den ilk bölüme açar, 3.000 ürün listede (${Date.now() - basla} ms)`);
    denetle(!(await varMi(mt.s, "[data-secili]")), "süzgeçsiz açılışta hiçbir ürün kendiliğinden seçilmez");
    await mt.baglam.close();

    console.log("\nPersonel, 360 px: okutmayla");
    const p = await ac(v.personel, EN, 360);
    await git(p.s, `${TASIMA}?depo=${v.depo}&kaynak=yok&hedef=${bolum["Shelf A1"]}`);
    await listeHazir(p.s);
    const [u20, u21, u22, u23] = [20, 21, 22, 23].map((i) => v.urunler[i]);
    await okut(p.s, kodOf(20));
    await bekle(async () => (await metin(p.s, "[data-secilen]")).includes(`1 product, ${v.adet(20)} pieces`), "bir okutma ürünün hepsini seçer");
    await okut(p.s, kodOf(20));
    await bekle(async () => /already selected/.test(await metin(p.s, "[data-son-okutulan]")), "ikinci okutma");
    denetle((await metin(p.s, "[data-secilen]")).includes(`1 product, ${v.adet(20)} pieces`), "ikinci okutma adedi değiştirmez");
    await okut(p.s, kodOf(21));
    await bekle(async () => (await metin(p.s, "[data-secilen]")).startsWith("Selected: 2 products"), "ikinci ürün");
    await ekran(p.s, "en-360-okutma");
    await duzen(p.s, "Taşıma 360 px", "[data-bolumler-arasi]");
    // Adet kutusundayken okutma: kutu değişmez, okutulan ürün seçilir
    await p.s.fill("[data-tasima-ara]", ENGLISH[21]);
    await bekle(() => varMi(p.s, urunQ(u21)), "arama");
    await p.s.click(`${urunQ(u21)} [data-tasima-adedi]`);
    await okut(p.s, kodOf(22));
    await bekle(async () => (await metin(p.s, "[data-secilen]")).startsWith("Selected: 3 products"), "kutudayken okutma");
    denetle((await deger(p.s, `${urunQ(u21)} [data-tasima-adedi]`)) === String(v.adet(21)), "okutma adet kutusuna düşmez");
    await p.s.fill("[data-tasima-ara]", "");
    await birak(p.s);
    await p.s.click("[data-kip-sec='bir']");
    await okut(p.s, kodOf(23));
    await okut(p.s, kodOf(23));
    await bekle(async () => (await metin(p.s, "[data-son-okutulan]")).endsWith("To move: 2"), "1 piece: her okutma bir artırır");
    denetle(true, "\"1 piece\" seçiliyken her okutma bir artırır");
    // Nereye değişince sorulur
    await p.s.selectOption("[data-tasima-yeri='nereye']", String(bolum["Shelf A2"]));
    await p.s.waitForSelector("[data-gecis-sorusu]", { timeout: 5_000 });
    await ekran(p.s, "en-360-gecis");
    await duzen(p.s, "Yer değişikliği sorusu 360 px", "[data-gecis-sorusu]");
    // Taşıma giderken okutulan ürün eklenmiş görünmez, nedeni yazar
    let birakKapi = () => {};
    const kapi = new Promise<void>((coz) => (birakKapi = coz));
    await p.s.route("**/panel/magaza/**", async (r) => {
      if (r.request().method() === "POST") await kapi;
      await r.continue();
    });
    await p.s.click("[data-tasi-ve-gec]");
    await birak(p.s);
    await okut(p.s, kodOf(24));
    await bekle(async () => /Not added: scan the product again/.test(await metin(p.s, "[data-tasima-hatasi]")), "taşınırken okutma");
    denetle(!(await varMi(p.s, "[data-tasima-bilgisi]")), "taşıma sürerken okutulan ürün eklenmez, yeniden okutulması istenir");
    await ekran(p.s, "en-360-eklenmedi");
    birakKapi();
    await listeTaze(p.s);
    await p.s.unroute("**/panel/magaza/**");
    denetle(!(await varMi(p.s, "[data-secili]")) && (await varMi(p.s, "[data-tasima-hatasi]")), "liste gelince o ürün seçili değil, yazı durur");
    denetle((await defter(u20)) === `["Shelf A1 ${v.adet(20)}"]` && (await defter(u23)) === '["Shelf A1 2"]' && (await deger(p.s, "[data-tasima-yeri='nereye']")) === String(bolum["Shelf A2"]), "seçilenler eski yere taşındı, ekran yeni yerde");
    // Başka bölümdeki ürün
    await birak(p.s);
    await okut(p.s, kodOf(20));
    await p.s.waitForSelector("[data-buraya-al]", { timeout: 15_000 });
    await ekran(p.s, "en-360-buraya");
    await duzen(p.s, "Buraya al 360 px", "[data-burada-yok]");
    await p.s.click("[data-kip-sec='hepsi']");
    await p.s.click("[data-buraya-tasi]");
    await bekle(async () => (await defter(u20)) === `["Shelf A2 ${v.adet(20)}"]`, "buraya al");
    await listeTaze(p.s);
    denetle(true, "başka bölümde duran ürün oradan buraya alındı");

    console.log("\nYarım kalan seçim, iki dokunuş, kaybolan yanıt");
    const [u30, u31] = [v.urunler[30], v.urunler[31]];
    await birak(p.s);
    await okut(p.s, kodOf(30));
    await bekle(async () => (await metin(p.s, "[data-secilen]")).startsWith("Selected: 1 product"), "seçim");
    await git(p.s, TASIMA);
    await p.s.waitForSelector("[data-secim-taslagi='1']", { timeout: 15_000 });
    await ekran(p.s, "en-360-taslak");
    await duzen(p.s, "Yarım kalan seçim 360 px", "[data-bolumler-arasi], [data-secim-taslagi]");
    await p.s.click("[data-taslagi-surdur]");
    await hazirDugme(p.s);
    const nOnce = await hareket(EN);
    await p.s.evaluate<void>("(() => { const d = document.querySelector('[data-tasi]'); d.click(); d.click(); })()");
    await p.s.waitForSelector("[data-tasima-bilgisi]", { timeout: 15_000 });
    denetle((await hareket(EN)) === nOnce + 1 && (await defter(u30)) === `["Shelf A2 ${v.adet(30)}"]`, "yarım kalan seçim sürdürüldü; Taşı'ya iki kez dokunmak bir kez taşır");
    await listeTaze(p.s);
    await okut(p.s, kodOf(31));
    await hazirDugme(p.s);
    let dusen = 0;
    await p.s.route("**/panel/magaza/**", async (r) => {
      if (r.request().method() !== "POST" || dusen++) return r.continue();
      await r.fetch();
      await r.abort();
    });
    await p.s.click("[data-tasi]");
    await p.s.waitForSelector("[data-bekleyen-tasima]", { timeout: 15_000 });
    await p.s.unroute("**/panel/magaza/**");
    await git(p.s, TASIMA);
    await p.s.waitForSelector("[data-tasimayi-yinele]", { timeout: 15_000 });
    await p.s.click("[data-tasimayi-yinele]");
    await p.s.waitForSelector("[data-tasima-bilgisi]", { timeout: 15_000 });
    denetle((await hareket(EN)) === nOnce + 2 && (await defter(u31)) === `["Shelf A2 ${v.adet(31)}"]`, "yanıtı kaybolan taşıma sayfa yenilenip yinelenince bir kez yazılı");

    console.log("\nMüdür, 1280 px: eşanlamlı, süzgeç, raf notu, geçmiş, ürün sayfası");
    const m = await ac(v.mudur, EN, 1280);
    await git(m.s, `${TASIMA}?depo=${v.depo}&kaynak=yok&hedef=${bolum["Shelf A3"]}`);
    await listeHazir(m.s);
    await m.s.fill("[data-tasima-ara]", "towel");
    await bekle(async () => (await oz(m.s, "[data-tasima-listesi]", "data-tasima-listesi")) === "1" && (await varMi(m.s, urunQ(v.urunler[7]))), "eşanlamlı arama");
    denetle(true, "\"towel\" adı Türkçe olan havluyu bulur");
    await ekran(m.s, "en-1280-esanlamli");
    await m.s.click("[data-hepsini-sec]");
    await m.s.click("[data-tasi]");
    await m.s.waitForSelector("[data-tasimayi-geri-al]:not([disabled])", { timeout: 15_000 });
    denetle((await defter(v.urunler[7])) === `["Shelf A3 ${v.adet(7)}"]`, "görünenlerin hepsi taşındı");
    await m.s.click("[data-tasimayi-geri-al]");
    await bekle(async () => (await defter(v.urunler[7])) === "[]", "geri alma");
    denetle(true, "taşıma geri alındı");
    await m.s.fill("[data-tasima-ara]", "");
    await m.s.click("[data-suz]");
    await m.s.selectOption("[data-raf-suzgeci]", "n:shelf z1");
    await bekle(async () => (await metin(m.s, "[data-secilen]")) === "Selected: 4 products, 20 pieces", "raf notu süzgeci");
    denetle((await oz(m.s, "[data-cok-yerli-urunler]", "data-cok-yerli-urunler")) === "1", "nota uyanlar sayılan adetle seçili gelir (Bölümsüz'ü aşmaz); iki yerde sayılan ayrı durur");
    await ekran(m.s, "en-1280-suzgec", true);
    await duzen(m.s, "Süzgeç 1280 px", "[data-bolumler-arasi]");
    await m.s.click("[data-yer-pulu]");
    denetle((await metin(m.s, "[data-secilen]")).startsWith("Selected: 0"), "süzgeç kalkınca kendiliğinden seçilen de kalkar");
    // Raf notundan bölüm
    await git(m.s, `${BOLUMLER}?yer=${v.depo}`);
    await m.s.waitForSelector("[data-raf-notu='Shelf Z1'] [data-nottan-bolum]", { timeout: 15_000 });
    await ekran(m.s, "en-1280-raf-notlari", true);
    await m.s.click("[data-raf-notu='Shelf Z1'] [data-nottan-bolum]");
    await m.s.waitForURL(/bolumler-arasi/, { timeout: 15_000 });
    await listeHazir(m.s);
    await hazirDugme(m.s);
    denetle((await m.s.evaluate<string>("document.querySelector(\"[data-tasima-yeri='nereye']\").selectedOptions[0].textContent")) === "Shelf Z1", "raf notundan açılan bölüm Nereye'de seçili");
    await m.s.click("[data-tasi]");
    await m.s.waitForSelector("[data-tasima-bilgisi]", { timeout: 15_000 });
    denetle((await defter(v.urunler[2])) === '["Shelf Z1 5"]', "raftakiler yeni bölüme taşındı");
    // Geçmiş: yeni adla, ürünleriyle
    await sql`UPDATE magaza_depo_bolumleri SET ad = 'Window shelf' WHERE id = ${bolum["Shelf A2"]}`;
    await git(m.s, `${TASIMA}?depo=${v.depo}`);
    await listeHazir(m.s);
    await m.s.click("[data-gecmis-tasimalar] > summary");
    await m.s.waitForSelector("[data-gecmis-listesi]", { timeout: 15_000 });
    const gecmis = await metin(m.s, "[data-gecmis-listesi]");
    denetle(gecmis.includes("No section → Shelf Z1") && gecmis.includes("Shelf A1 → Window shelf") && !gecmis.includes("Shelf A2") && gecmis.includes("Otieno") && gecmis.includes("Wanjiru"), "geçmiş taşımalar: bugünkü adlar ve taşıyanlar");
    await m.s.click("[data-gecmis-tasima] details > summary");
    await m.s.waitForSelector("[data-gecmis-urunleri]", { timeout: 15_000 });
    await m.s.evaluate<void>("document.querySelector('[data-gecmis-tasimalar]').scrollIntoView()");
    await ekran(m.s, "en-1280-gecmis");
    // Ürünün sayfasından
    await git(m.s, `/panel/magaza/urunler/${u22}`);
    await ekran(m.s, "en-1280-urun");
    denetle(/Shelf A1/.test(await metin(m.s, "main")), "ürünün sayfası bölümünü yazar");
    await m.s.click(`main a[href*='bolumler-arasi'][href*='urun=${u22}']`);
    await listeHazir(m.s);
    denetle((await oz(m.s, "[data-tasima-listesi]", "data-tasima-listesi")) === "1" && (await varMi(m.s, urunQ(u22))), "ürün sayfasındaki bağlantı taşımayı o ürünle açar");
    await ekran(m.s, "en-1280-urunden-tasima");
    if (!(await varMi(m.s, `${urunQ(u22)}[data-secili]`))) await m.s.click(`${urunQ(u22)} [data-tumu]`);
    await m.s.selectOption("[data-tasima-yeri='nereye']", String(bolum["Shelf A5"]));
    await hazirDugme(m.s);
    await m.s.click("[data-tasi]");
    await bekle(async () => (await defter(u22)) === `["Shelf A5 ${v.adet(22)}"]`, "üründen taşıma");
    denetle(true, "üründen açılan taşıma yazıldı");

    console.log("\nYönetici, 1280 px");
    const y = await ac(yonetici, EN, 1280);
    await git(y.s, `${BOLUMLER}?yer=${v.depo}`);
    await y.s.click("[data-toplu-ac]");
    await y.s.fill("[data-toplu-adlar]", "Rack 1\nrack 1\nShelf A3\nRack 2");
    denetle((await metin(y.s, "[data-toplu-var]")).includes("Shelf A3") && (await varMi(y.s, "[data-toplu-kaydet='2']")), "yazılan listede yinelenen ve var olan ad atlanır");
    await y.s.click("[data-toplu-kaydet='2']");
    await y.s.waitForSelector("[data-toplu-acilan='2']", { timeout: 15_000 });
    await ekran(y.s, "en-1280-yonetici", true);
    await y.s.click("[data-toplu-yerlestir]");
    await listeHazir(y.s);
    await okut(y.s, kodOf(40));
    await hazirDugme(y.s);
    await y.s.click("[data-tasi]");
    await bekle(async () => (await defter(v.urunler[40])) === `["Rack 1 ${v.adet(40)}"]`, "yönetici taşır");
    denetle(true, "yönetici bölüm açar ve taşır");

    denetle((await sabit()) === once, "taşımalardan sonra özet, belgeler, satırlar ve okutmalar başlangıçtaki gibi");

    console.log("\nDepoda sayım açıkken");
    const acik = (await belge.belgeAc({ id: v.mudur.id, name: v.mudur.name, role: v.mudur.role, branchId: EN }, EN, { tur: "sayim", kapsam: "tam", depo: v.depo })).id;
    const nSayim = await hareket(EN);
    for (const [ad, x] of [["yonetici-1280", y], ["mudur-1280", m], ["personel-360", p]] as const) {
      await git(x.s, `${TASIMA}?depo=${v.depo}&kaynak=yok&hedef=${bolum["Shelf A1"]}`);
      await x.s.waitForSelector("[data-bolumler-arasi][data-hazir]", { timeout: 20_000 });
      await bekle(async () => /A count is open/.test(await metin(x.s, "[data-bolumler-arasi]")), "sayım uyarısı");
      denetle(!(await varMi(x.s, "[data-tasi]:not([disabled])")) && !(await varMi(x.s, "[data-hepsini-sec]:not([disabled])")) && !(await varMi(x.s, "[data-raf-suzgeci]")), `${ad}: sayım açıkken taşınmaz, raf notu süzgeci yok`);
      await birak(x.s);
      await okut(x.s, kodOf(50));
      await new Promise((r) => setTimeout(r, 700));
      denetle(!(await varMi(x.s, "[data-secili]")), `${ad}: okutma seçmez`);
      await x.s.click("[data-gecmis-tasimalar] > summary");
      await x.s.waitForSelector("[data-gecmis-listesi]", { timeout: 15_000 });
      if (ad === "personel-360") {
        const yazi = await metin(x.s, "[data-bolumler-arasi]");
        denetle(!(await varMi(x.s, "[data-tasima-urunu]")) && !/\d+ (pieces|products?|here)/.test(yazi.replace(/Selected: 0 products, 0 pieces/, "")), "personelin ekranında ürün, adet ve gizlenen ürünün sayısı yok");
        await duzen(x.s, "Sayım açıkken 360 px", "[data-bolumler-arasi]");
      }
      await ekran(x.s, `en-${ad}-sayimda`, true);
    }
    await git(m.s, `${BOLUMLER}?yer=${v.depo}`);
    await ekran(m.s, "en-1280-bolumler-sayimda", true);
    denetle((await hareket(EN)) === nSayim, "sayım açıkken hareket yazılmadı");
    await belge.belgeyiIptalEt({ id: v.mudur.id, name: v.mudur.name, role: v.mudur.role, branchId: EN }, acik, "e2e");

    console.log("\nTürkçe mağaza");
    for (const g of [360, 1280]) {
      const x = await ac(t.mudur, TR, g);
      await git(x.s, `${BOLUMLER}?yer=${t.depo}`);
      await x.s.click("[data-toplu-ac]");
      await x.s.fill("[data-numara='bas']", g === 360 ? "Raf A" : "Raf B");
      await x.s.fill("[data-numara='son']", "10");
      await x.s.click("[data-numarali-ekle='10']");
      await ekran(x.s, `tr-${g}-toplu`, true);
      await duzen(x.s, `Toplu ekleme (Türkçe) ${g} px`, "main", true);
      await x.s.click("[data-toplu-kaydet='10']");
      await x.s.waitForSelector("[data-toplu-acilan='10']", { timeout: 15_000 });
      await x.s.click("[data-toplu-yerlestir]");
      await listeHazir(x.s);
      const i = g === 360 ? 0 : 1;
      await okut(x.s, kodOf(t.taban + i));
      await hazirDugme(x.s);
      await x.s.click("[data-tasi]");
      await bekle(async () => (await defter(t.urunler[i])) === JSON.stringify([`${g === 360 ? "Raf A1" : "Raf B1"} ${t.adet(i)}`]), "Türkçe mağazada taşıma");
      await x.s.click("[data-suz]");
      await x.s.selectOption("[data-raf-suzgeci]", "n:raf z1");
      await x.s.waitForSelector("[data-cok-yerli-urunler]", { timeout: 10_000 });
      await x.s.click("[data-gecmis-tasimalar] > summary");
      await x.s.waitForSelector("[data-gecmis-listesi]", { timeout: 15_000 });
      await ekran(x.s, `tr-${g}-tasima`, true);
      await duzen(x.s, `Taşıma (Türkçe) ${g} px`, "[data-bolumler-arasi]", true);
      denetle(!/Move|section|Filter|Past|Undo|Each scan/.test(await metin(x.s, "[data-bolumler-arasi]")), `Türkçe mağaza ${g} px: ekran Türkçe`);
      await x.baglam.close();
    }
    await p.s.setViewportSize({ width: 320, height: 640 });
    await git(p.s, `${TASIMA}?depo=${v.depo}&kaynak=yok&hedef=${bolum["Shelf A1"]}&not=${encodeURIComponent("Shelf Z2")}`);
    await p.s.waitForSelector("[data-cok-yerli]", { timeout: 15_000 });
    await ekran(p.s, "en-320-cok-yerli", true);
    await duzen(p.s, "Birden çok yerde sayılan 320 px", "[data-bolumler-arasi]");
    for (const x of [m, p, y]) await x.baglam.close();
    denetle((await sabit()) === once, "sonda özet, belgeler, satırlar ve okutmalar başlangıçtaki gibi");
    for (const x of [EN, TR]) await sil(sql, x);
  } finally {
    await tarayici.close();
    await sunucuKapat(sunucu);
    await sql.end();
    await (await import("../src/server/db")).getDb().$client.end();
  }
  console.log(hatalar.length ? `\n${hatalar.length} hata:\n- ${hatalar.join("\n- ")}` : "\nHepsi geçti");
  process.exit(hatalar.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
