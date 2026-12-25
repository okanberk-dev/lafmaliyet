/**
 * Raporlar, Gelir-gider, Analiz & senaryo ve Tutarlılık kişinin dilinde (docs/DIL.md), gerçek tarayıcıda; iki kafenin örnek kayıtlarıyla.
 *
 * 1. İngilizce seçmiş yönetici Gelir-gider'de hücreye "1.250" yazar: iki türlü okunur diye kaydedilmez; "1,250.50" 1250,50
 *    olarak kaydedilir.
 *    Aylık ciroya eksi tutar İngilizce reddedilir. Telefonun ay seçicisinde hiçbir seçenek 390 ve 320 px'te kesilmez.
 *    Senaryonun tutar kutusu ve Tutarlılık'ın Alınan kutusu da aynı kuralla okur; Alınan'a "2.500" yazılmaz, "2,500" 2500 olur.
 * 2. Gelir-gider, raporlar, Analiz ve Tutarlılık (Tuzla, Marina, Tümü, Kenya mağazası): kayıtlardaki adlar dışında Türkçe sözcük ve Türkçe
 *    yazılmış sayı yok, dökümler ve ipuçları dahil; 1280, 768 ve 320 px'te yatay taşma yok.
 * 3. Dil seçmemiş yöneticide aynı sayfaların tutarları aynı, başlıkları Türkçe (satır satır aynılık: scripts/dil-aynilik-e2e.ts).
 * 4. Dolu Kaçak raporu telefonda (kafe ve mağaza, iki dilde, 390 ve 320 px): sabit ilk sütunun yanında her rakam sütununa yer
 *    kalır, sona kaydırınca son sütun görünür; İngilizcesinde Türkçe sözcük yok.
 *
 *   dropdb --if-exists lm_dil_e2e && createdb lm_dil_e2e
 *   DATABASE_URL=postgres://localhost/lm_dil_e2e npx tsx scripts/predeploy.ts
 *   npx next build
 *   NODE_PATH=<playwright'ın node_modules'ü> E2E_DATABASE_URL=postgres://localhost/lm_dil_e2e npx tsx scripts/dil-raporlar-e2e.ts
 *
 * Seçenekler (ortam): E2E_PORT (3963), E2E_KANAL (chrome: kurulu Chrome), E2E_EKRAN (ekran görüntülerinin klasörü).
 */

import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import { SUBE_AYAR_GRUBU } from "../src/lib/asilpos/eski-adlar";
import { ALL_BRANCHES, BRANCH_COOKIE } from "../src/lib/branches";
import { businessDate } from "../src/lib/cash-report";
import { sozcukler, turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { shiftMonth } from "../src/lib/reminders";
import { monthRange } from "../src/lib/site-sales/schema";
import type { DB } from "../src/server/db";
import * as sema from "../src/server/db/schema";
import { seedSubeAyrimi } from "../tests/helpers/sube-ayrimi-tohum";

import { durul, girisYap, hazirla, MAGAZA, magazaHazirla, sunucuAc, sunucuKapat, tarayiciAc, type Sayfa } from "./dil-e2e-ortak";
import { isLocalDbUrl } from "./test-db";

const DB_URL = process.env.E2E_DATABASE_URL?.trim() ?? "";
const PORT = Number(process.env.E2E_PORT ?? 3963);
const BASE = `http://localhost:${PORT}`;
const EKRAN = process.env.E2E_EKRAN?.trim() || null;

let adim = 0;
const hatalar: string[] = [];
function denetle(kosul: unknown, metin: string): void {
  adim++;
  console.log(`  ${kosul ? "✓" : "✗"} ${metin}`);
  if (!kosul) hatalar.push(metin);
}

const metin = (s: Sayfa, secici = "main") => s.evaluate<string>(`document.querySelector(${JSON.stringify(secici)})?.innerText ?? ""`);
const adlari = (s: Sayfa) =>
  s.evaluate<string>("[...document.querySelectorAll('main [aria-label], main [placeholder], main [title]')].flatMap((e) => ['aria-label', 'placeholder', 'title'].map((a) => e.getAttribute(a) ?? '')).filter(Boolean).join('\\n')");
const bekle = (s: Sayfa, r: RegExp) => s.waitForFunction(`${r}.test(document.body.innerText)`, undefined, { timeout: 20_000 }).then(() => true, () => false);
/** Ekrandaki lira ve şilin tutarları, ayraçsız ve sıralı */
const tutarlar = (m: string) => [...m.matchAll(/[−-]?\d[\d.,]*\s(?:₺|KES)/g)].map((x) => x[0].replace(/[.,\s]/g, "")).sort().join(" ");

/** Görünen tabloların ilk sütunu, kaydırma alanı, en geniş öteki hücresi; sona kaydırınca son hücre sabit sütunun dışında mı */
const SABIT_SUTUN = `[...document.querySelectorAll("main table")].filter((t) => t.offsetParent).map((t) => {
  const alan = t.parentElement;
  alan.scrollLeft = alan.scrollWidth;
  const [ilk, ...oteki] = [...t.querySelector("tbody tr").children].map((h) => h.getBoundingClientRect());
  const a = alan.getBoundingClientRect(), son = oteki.at(-1);
  return { alan: Math.floor(a.width), ilk: Math.ceil(ilk.width), genis: Math.ceil(Math.max(...oteki.map((h) => h.width))), son: son.left >= ilk.right - 1 && son.right <= a.right + 1 };
})`;
interface SabitSutun {
  alan: number;
  ilk: number;
  genis: number;
  son: boolean;
}

async function main() {
  if (!isLocalDbUrl(DB_URL)) {
    console.error("E2E_DATABASE_URL bu bilgisayardaki, göçleri uygulanmış bir Postgres olmalı: deneme kayıt yazar.");
    process.exit(2);
  }
  if (EKRAN) mkdirSync(EKRAN, { recursive: true });
  const sql = postgres(DB_URL, { max: 2, onnotice: () => {} });
  const parola = randomBytes(18).toString("base64url");
  const k = await hazirla(sql, parola);
  const gun = businessDate();
  if (!(await sql`SELECT 1 FROM shifts LIMIT 1`).length) {
    const tohum = postgres(DB_URL, { max: 2, onnotice: () => {} });
    await seedSubeAyrimi(drizzle(tohum, { schema: sema }) as unknown as DB, gun).finally(() => tohum.end());
  }
  await sql`UPDATE users SET locale = 'en' WHERE id = ${k.asil.id}`;
  await sql`DELETE FROM pnl_entries WHERE row_key = 'manual:sigorta'`;
  // 4. adımın kayıtları: Marina'nın geçiş günü öteki adımların sayfalarını değiştirir, orada yazılır
  const KACAK = "e2e-dil-kacak";
  const kacakSil = async () => {
    await sql`DELETE FROM branch_settings WHERE updated_by = ${KACAK}`;
    await sql`DELETE FROM stock_counts WHERE counted_by = ${KACAK}`;
  };
  await kacakSil();
  // Siteden çekilmiş bir ay: online satışın üç satırı ve ipuçları da çizilsin
  const ay = gun.slice(0, 7);
  const tutar = { orders: 2, grossMinor: 120_000, discountMinor: 0, deliveryMinor: 0, refundedMinor: 10_000, netMinor: 110_000, kdvMinor: 5_000, unknownKdvNetMinor: 55_000 };
  const siteAyi = {
    version: 1, month: ay, pulledAt: `${gun}T06:00:00.000Z`, now: `${gun}T06:00:00.000Z`, ...monthRange(ay), closed: false, cafe: { ...tutar, lines: [] }, shop: tutar,
    karaoke: { bookings: 1, collectedMinor: 60_000, refundedMinor: 0, netMinor: 60_000, refundPendingMinor: 0, kdvMinor: 0, unknownKdvNetMinor: 60_000 },
    manual: { orders: 0, grossMinor: 0, netMinor: 0 },
  };
  await sql`INSERT INTO integration_state (key, value) VALUES (${`site_sales:${ay}`}, ${sql.json(siteAyi)}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;

  // Kayıtta yazılı adlar ve notlar çevrilmez: ekranda geçince Türkçe sayılmaz
  const adlar = await sql<{ ad: string | null }[]>`
    SELECT name AS ad FROM users UNION SELECT section FROM findings UNION SELECT title FROM findings UNION SELECT regexp_split_to_table(detail, E'\\n') FROM findings UNION SELECT name FROM branches UNION SELECT name FROM staff UNION SELECT person_name FROM shifts UNION SELECT name FROM expense_categories
    UNION SELECT description FROM expense_entries UNION SELECT name FROM fixed_expenses UNION SELECT supplier FROM invoices UNION SELECT category FROM invoices UNION SELECT name FROM suppliers
    UNION SELECT store FROM cash_outs UNION SELECT description FROM cash_outs UNION SELECT name FROM products UNION SELECT name FROM ingredients UNION SELECT note FROM months UNION SELECT note FROM pnl_entries
    UNION SELECT channel FROM commission_months UNION SELECT name FROM waste_entries UNION SELECT reason FROM waste_entries UNION SELECT pos_name FROM sales_lines UNION SELECT submitted_by_name FROM cash_reports UNION SELECT name FROM count_groups UNION SELECT name FROM ingredient_categories UNION SELECT name FROM categories`;
  // Satırın altındaki malzeme kategorileri küçük harfle yazılır
  const yazilar = [...new Set(adlar.flatMap((x) => [x.ad?.trim() ?? "", x.ad?.trim().toLocaleLowerCase("tr-TR") ?? ""]).filter((x) => x.length > 2))].sort((x, y) => y.length - x.length);
  const PARCA = new Set(adlar.filter((x) => x.ad && (x.ad.trim().length < 3 || /^\p{Lu}[\p{Ll}\d]+ \p{Lu}\p{L}*$/u.test(x.ad))).flatMap((x) => sozcukler(x.ad!)).map((x) => x.toLocaleLowerCase("tr-TR")));
  const kalanlar = (ham: string) => {
    let m = ham.replace(/\S+@\S+/g, " ");
    for (const y of yazilar) m = m.split(y).join(" ");
    return [
      ...turkceKalanlar(m, TURKCE_ASCII).filter((x) => !PARCA.has(x.toLocaleLowerCase("tr-TR")) && !/^\p{Lu}{1,2}$/u.test(x)),
      ...(m.match(/(?<![\d.,])(?!0)\d{1,3}(?:\.\d{3})+(?![\d.])|(?<![\d.,])\d+,\d{1,2}(?!\d)/g) ?? []),
    ];
  };

  // Önce tarayıcı: Playwright bulunamazsa geride açık sunucu kalmasın
  const tarayici = await tarayiciAc();
  const sunucu = await sunucuAc(process.cwd(), PORT, DB_URL, randomBytes(32).toString("hex")).catch(async (e) => {
    await tarayici.close();
    throw e;
  });
  const temiz = (m: string, ad: string) => {
    const kalan = [...new Set(kalanlar(m))];
    const satir = m.split("\n").find((x) => kalanlar(x).length);
    denetle(m.trim() && !kalan.length, `${ad}: Türkçe sözcük ve sayı yok${kalan.length ? ` (${kalan.slice(0, 20).join(", ")}; "${satir?.slice(0, 200)}")` : ""}`);
  };
  const cek = async (s: Sayfa, ad: string) => void (EKRAN && (await s.screenshot({ path: join(EKRAN, `${ad}.png`), fullPage: true })));
  try {
    const b = await tarayici.newContext({ viewport: { width: 1280, height: 900 }, locale: "tr-TR" });
    const s = await b.newPage();
    s.on("pageerror", (e: Error) => denetle(false, `sayfa hatası: ${e.message}`));
    await s.goto(`${BASE}/giris`, { waitUntil: "networkidle" });
    await girisYap(s, k.asil.eposta, parola);
    const sec = (x: string) => b.addCookies([{ name: BRANCH_COOKIE, value: x, url: BASE, sameSite: "Lax" }]);
    const ac = async (yol: string) => {
      await s.goto(`${BASE}${yol}`, { waitUntil: "networkidle" });
      await durul(s);
    };

    console.log("1. Gelir-gider'de hücreye tutar yazmak (İngilizce)");
    await sec(ALL_BRANCHES);
    await ac("/panel/gelir-gider");
    const HUCRE = "main tr:has-text('Business insurance') button[data-pnl-col]";
    const KUTU = "main tr:has-text('Business insurance') input[inputmode=decimal]";
    await s.click(HUCRE);
    await s.fill(KUTU, "1.250");
    await s.keyboard.press("Enter");
    denetle(await bekle(s, /can be read two ways/), '"1.250": iki türlü okunur, İngilizce soruldu');
    denetle(!(await sql`SELECT 1 FROM pnl_entries WHERE row_key = 'manual:sigorta'`).length, "iki türlü okunan yazım kaydedilmedi");
    await cek(s, "hucre-belirsiz");
    await ac("/panel/gelir-gider");
    await s.click(HUCRE);
    await s.fill(KUTU, "1,250.50");
    await s.keyboard.press("Enter");
    let yazilan: number | null = null;
    for (let i = 0; i < 60 && yazilan === null; i++) {
      yazilan = (await sql<{ amount: number }[]>`SELECT amount FROM pnl_entries WHERE row_key = 'manual:sigorta'`)[0]?.amount ?? null;
      if (yazilan === null) await new Promise((r) => setTimeout(r, 250));
    }
    denetle(Number(yazilan) === 1250.5, `"1,250.50" 1250,50 olarak kaydedildi (${yazilan})`);

    console.log("1b. Senaryonun ve Alınan'ın kutuları (İngilizce)");
    await ac("/panel/analiz?gorunum=senaryo");
    await s.fill("#sc-extra", "30.000");
    denetle(await bekle(s, /can be read two ways/), 'senaryo "30.000": iki türlü okunur, soruldu');
    await s.fill("#sc-extra", "30,000");
    denetle(await s.waitForFunction("!/can be read two ways/.test(document.body.innerText)", undefined, { timeout: 20_000 }).then(() => true, () => false), 'senaryo "30,000" okundu');
    await cek(s, "senaryo-kutu");
    await ac("/panel/tutarlilik?tum=1");
    const ALINAN = "main table input[aria-label*='quantity bought']:not([disabled]) >> nth=0";
    const alimlar = async () => (await sql<{ ingredient_id: number; month: string; qty: number }[]>`SELECT ingredient_id, month, qty FROM purchase_quantities ORDER BY month, ingredient_id`).map((x) => `${x.month} ${x.ingredient_id} ${Number(x.qty)}`);
    const once1 = await alimlar();
    await s.click(ALINAN);
    await s.fill(ALINAN, "2.500");
    await s.keyboard.press("Enter");
    denetle(await bekle(s, /can be read two ways/), 'Alınan "2.500": iki türlü okunur, soruldu');
    denetle((await alimlar()).join() === once1.join(), "iki türlü okunan miktar kaydedilmedi");
    // Aynı veritabanıyla ikinci koşuda kutuda 2500 durur: değişmeyen miktar yazılmaz, öteki sayı denenir
    const miktar = (await s.evaluate<string>("[...document.querySelectorAll(\"main table input[aria-label*='quantity bought']\")].find((x) => !x.disabled)?.value ?? ''")).replace(",", "") === "2500" ? 3_500 : 2_500;
    await s.click(ALINAN);
    await s.fill(ALINAN, miktar.toLocaleString("en-GB"));
    await s.keyboard.press("Enter");
    let yeni: string[] = [];
    for (let i = 0; i < 60 && !yeni.length; i++) {
      yeni = (await alimlar()).filter((x) => !once1.includes(x));
      if (!yeni.length) await new Promise((r) => setTimeout(r, 250));
    }
    denetle(yeni.length === 1 && yeni[0].endsWith(` ${miktar}`), `Alınan "${miktar.toLocaleString("en-GB")}" ${miktar} olarak kaydedildi (${yeni.join()})`);

    await sec("marina");
    await ac("/panel/gelir-gider");
    const ciro = (await sql`SELECT pos_revenue FROM months WHERE branch_id = 'marina' ORDER BY month`).map((x) => x.pos_revenue).join();
    await s.click("main tr:has-text('Monthly revenue (incl. VAT') button[data-pnl-col] >> nth=0");
    await s.fill("main tr:has-text('Monthly revenue (incl. VAT') input[inputmode=decimal]", "-500");
    await s.keyboard.press("Enter");
    denetle(await bekle(s, /The amount can’t be negative/), "aylık ciroya eksi tutar: İngilizce reddedildi");
    denetle((await sql`SELECT pos_revenue FROM months WHERE branch_id = 'marina' ORDER BY month`).map((x) => x.pos_revenue).join() === ciro, "eksi ciro kaydedilmedi");
    await sec(ALL_BRANCHES);
    for (const w of [390, 320]) {
      await s.setViewportSize({ width: w, height: 844 });
      await ac("/panel/gelir-gider");
      const [en, secenekler] = await s.evaluate<[number, [string, number][]]>(`(() => {
        const s = document.querySelector("main select[aria-label='Choose a month']");
        const b = getComputedStyle(s), c = document.createElement("canvas").getContext("2d");
        c.font = b.fontWeight + " " + b.fontSize + " " + b.fontFamily;
        const aylar = "January February March April May June July August September October November December".split(" ").map((a) => a.slice(0, 3) + " 2026 · no data");
        return [s.clientWidth - parseFloat(b.paddingLeft) - parseFloat(b.paddingRight), [...[...s.options].map((o) => o.text), ...aylar].map((t) => [t, c.measureText(t).width])];
      })()`);
      const uzun = secenekler.reduce((a, b) => (b[1] > a[1] ? b : a));
      denetle(uzun[1] <= en, `ay seçici ${w} px: en uzun seçenek sığıyor ("${uzun[0]}" ${uzun[1].toFixed(1)} / ${en})`);
      await cek(s, `ay-secici-${w}`);
    }
    await s.setViewportSize({ width: 1280, height: 900 });

    console.log("2. Ekranlar (İngilizce)");
    const RAPORLAR = ["/panel/gelir-gider", "/panel/raporlar", "/panel/raporlar/kayip", "/panel/raporlar/kacak", "/panel/analiz", "/panel/analiz?gorunum=senaryo", "/panel/tutarlilik?tum=1"];
    const gezi = [
      { ad: "Tuzla", sube: "tuzla", yollar: RAPORLAR },
      { ad: "Marina", sube: "marina", yollar: RAPORLAR },
      { ad: "Tümü", sube: ALL_BRANCHES, yollar: RAPORLAR },
      { ad: "Kenya mağazası", sube: MAGAZA, yollar: ["/panel/gelir-gider", "/panel/raporlar/kayip"] },
    ];
    const okunan = new Map<string, string>();
    for (const { ad, sube, yollar } of gezi) {
      await sec(sube);
      for (const yol of yollar)
        for (const w of [1280, 768, 320]) {
          await s.setViewportSize({ width: w, height: 900 });
          await ac(yol);
          const [sw, cw] = await s.evaluate<[number, number]>("[document.documentElement.scrollWidth, document.documentElement.clientWidth]");
          denetle(sw <= cw, `${ad} ${yol} ${w} px: yatay taşma yok (${sw} / ${cw})`);
          await cek(s, `${sube}${yol.replace(/\W+/g, "-")}-${w}`);
          if (w === 768) continue;
          await s.evaluate("document.querySelectorAll('main details').forEach((d) => { d.open = true; })");
          const m = await metin(s);
          if (w === 1280) okunan.set(`${sube} ${yol}`, tutarlar(m));
          temiz(m, `${ad} ${yol} ${w} px`);
          temiz((await adlari(s)) || "no labels", `${ad} ${yol} ${w} px: ipuçları ve adlar`);
        }
    }

    console.log("3. Aynı sayfalar (dil seçilmemiş)");
    await sql`UPDATE users SET locale = NULL WHERE id = ${k.asil.id}`;
    await s.setViewportSize({ width: 1280, height: 900 });
    const BASLIK: Record<string, string> = { "/panel/gelir-gider": "Gelir-gider", "/panel/raporlar": "Şube karşılaştırma", "/panel/raporlar/kayip": "Kayıp önleme", "/panel/raporlar/kacak": "Kaçak raporu", "/panel/analiz": "Analiz & senaryo", "/panel/analiz?gorunum=senaryo": "Analiz & senaryo", "/panel/tutarlilik?tum=1": "Tutarlılık" };
    for (const { ad, sube, yollar } of gezi) {
      await sec(sube);
      for (const yol of yollar) {
        await ac(yol);
        await s.evaluate("document.querySelectorAll('main details').forEach((d) => { d.open = true; })");
        const m = await metin(s);
        if (sube !== MAGAZA) denetle((await metin(s, "main h1")).includes(BASLIK[yol]), `${ad} ${yol}: başlık "${BASLIK[yol]}"`);
        const [tr, en] = [tutarlar(m), okunan.get(`${sube} ${yol}`)];
        denetle(tr === en, `${ad} ${yol}: tutarlar iki dilde aynı${tr === en ? ` (${tr ? tr.split(" ").length : 0})` : ` (tr ${tr.slice(0, 300)} / en ${en?.slice(0, 300)})`}`);
      }
    }

    console.log("4. Dolu Kaçak raporu telefonda");
    // Kafe: art arda iki ay sonu sayımı, eksik ve fazla çıkan kalemler. Mağaza: stok kodlu ürünlerin uygulanmış sayımı
    const [once, sonra] = [shiftMonth(ay, -2), shiftMonth(ay, -1)];
    await sql`INSERT INTO branch_settings (branch_id, grp, value, updated_by) VALUES ('marina', ${SUBE_AYAR_GRUBU}, ${sql.json({ switchDay: `${once}-01` })}, ${KACAK})`;
    const malzemeler = await sql<{ id: number }[]>`SELECT id FROM ingredients WHERE active AND id NOT IN (SELECT ingredient_id FROM stock_counts WHERE branch_id = 'marina') ORDER BY id LIMIT 6`;
    for (const [i, { id }] of malzemeler.entries())
      for (const [m, adet] of [[once, 125_500], [sonra, i % 2 ? 98_750 : 141_250]] as const) await sql`INSERT INTO stock_counts (month, branch_id, ingredient_id, qty, counted_by) VALUES (${m}, 'marina', ${id}, ${adet}, ${KACAK})`;
    await magazaHazirla(sql, parola);
    for (const dil of ["en", "tr"] as const) for (const [ad, sube, enAz] of [["Marina", "marina", 3], ["Kenya mağazası", MAGAZA, 1]] as const) {
      await sql`UPDATE users SET locale = ${dil} WHERE id = ${k.asil.id}`;
      await sec(sube);
      for (const w of [390, 320]) {
        const yer = `${ad} Kaçak raporu (${dil}), ${w} px`;
        await s.setViewportSize({ width: w, height: 844 });
        await ac("/panel/raporlar/kacak");
        await s.evaluate("document.querySelectorAll('main details').forEach((d) => { d.open = true; })");
        if (dil === "en") temiz(await metin(s), yer);
        const t = await s.evaluate<SabitSutun[]>(SABIT_SUTUN);
        denetle(t.length >= enAz, `${yer}: tablolar dolu (${t.length})`);
        denetle(t.every((x) => x.son && x.ilk + x.genis <= x.alan), `${yer}: sabit sütunun yanında her rakam görünür (${t.map((x) => `${x.ilk} + ${x.genis} / ${x.alan}${x.son ? "" : ", son sütun örtülü"}`).join("; ")})`);
        await cek(s, `kacak-dolu-${sube}-${dil}-${w}`);
      }
    }
    await kacakSil();
  } finally {
    await tarayici.close();
    await sunucuKapat(sunucu);
    await sql.end();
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
