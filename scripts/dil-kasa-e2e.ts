/**
 * Kasa raporu ve Stok sayımı kişinin dilinde (docs/DIL.md), gerçek tarayıcıda; iki kafenin örnek kayıtlarıyla.
 *
 * 1. İngilizce seçmiş yönetici kasa raporu yazar: "1,5" iki türlü okunur diye sorulur, "1,250.50" 1250,50 olarak kaydedilir.
 * 2. Kasadan çıkan ekler; tutar ve satır veritabanında.
 * 3. Stok sayımı: miktar İngilizce yazımıyla girilir, kaydedilir. Mal girişi: aynı kural, kayıttaki birim adı değişmez.
 * 4. İngilizce seçmiş yönetici, müdür ve personel (bekleyen ve karara bağlanmış kendi istekleriyle): Kasa ve Sayım'ın ekranlarında, kayıtlardaki adlar dışında Türkçe sözcük
 *    ve Türkçe yazılmış sayı yok; 1280, 768 ve 320 px'te yatay taşma yok.
 * 5. Dil form açıkken değişir: kutulardaki sayı yeni dilin yazımına geçer, gönderilen tutar aynı.
 * 6. Dil seçmemiş yönetici: aynı ekranlar Türkçe (satır satır aynılık: scripts/dil-aynilik-e2e.ts, bu veritabanıyla da koşar).
 *
 *   dropdb --if-exists lm_dil_e2e && createdb lm_dil_e2e
 *   DATABASE_URL=postgres://localhost/lm_dil_e2e npx tsx scripts/predeploy.ts
 *   npx next build
 *   NODE_PATH=<playwright'ın node_modules'ü> E2E_DATABASE_URL=postgres://localhost/lm_dil_e2e npx tsx scripts/dil-kasa-e2e.ts
 *
 * Seçenekler (ortam): E2E_PORT (3957), E2E_KANAL (chrome: kurulu Chrome), E2E_EKRAN (ekran görüntülerinin klasörü).
 */

import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import { ALL_BRANCHES, BRANCH_COOKIE } from "../src/lib/branches";
import { cashOutRequestTitle, photoRemovalTitle } from "../src/lib/cash-out-requests";
import { businessDate, revisionDataOf } from "../src/lib/cash-report";
import { cashDaySubject, correctionTitle, CorrectionPayload } from "../src/lib/cash-requests";
import { closedSpecialTitle, closedTitle, zGapOf } from "../src/lib/closed-days";
import { istekNotuMetin, zBosluguMetin } from "../src/lib/istek-notu-metin";
import { sozcukler, turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { parseKasaFoyu } from "../src/lib/modpos/foy";
import { addDays } from "../src/lib/reminders";
import type { DB } from "../src/server/db";
import * as sema from "../src/server/db/schema";
import { storeFoy } from "../tests/helpers/modpos-foy";
import { seedSubeAyrimi } from "../tests/helpers/sube-ayrimi-tohum";

import { durul, girisYap, hazirla, MAGAZA, sunucuAc, sunucuKapat, tarayiciAc, type Sayfa } from "./dil-e2e-ortak";
import { isLocalDbUrl } from "./test-db";

const DB_URL = process.env.E2E_DATABASE_URL?.trim() ?? "";
const PORT = Number(process.env.E2E_PORT ?? 3957);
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
const bekle = (s: Sayfa, r: RegExp) => s.waitForFunction(`${r}.test(document.body.innerText)`, undefined, { timeout: 20_000 }).then(() => true, () => false);

/** İki kafenin örnek kayıtları (bir kez): raporlar, sayımlar, istekler, eski kasa günü, kapalı gün, açık stok dönemi */
async function tohumla(sql: postgres.Sql, gun: string): Promise<void> {
  if ((await sql`SELECT 1 FROM cash_reports LIMIT 1`).length) return;
  const db = drizzle(sql, { schema: sema }) as unknown as DB;
  const t = await seedSubeAyrimi(db, gun);
  const foy = parseKasaFoyu(readFileSync("tests/fixtures/modpos/belge-ornegi.xml", "utf8"));
  if (foy.ok) await storeFoy(db, { ...foy.foy, kasaGunu: addDays(gun, -6) }, new Date(`${addDays(gun, -5)}T09:00:00+03:00`));
  // Geçen ayın sayımı tam ve stok dönemi açık: Eldeki stok ve Mal girişi dolu gelir
  await sql`INSERT INTO stock_counts (month, branch_id, ingredient_id, qty, counted_by) SELECT ${t.prevMonth}, 'marina', id, 1000, 'Staff E2E' FROM ingredients ON CONFLICT DO NOTHING`;
  await sql`INSERT INTO stock_ledger_periods (branch_id, opening_count_month, starts_on, status) VALUES ('marina', ${t.prevMonth}, ${`${gun.slice(0, 7)}-01`}, 'acik') ON CONFLICT DO NOTHING`;
  await sql`INSERT INTO special_days (date_from, date_to, kind, title, branch_id, created_by_name) VALUES (${addDays(gun, -5)}, ${addDays(gun, -5)}, 'kapali', 'Repairs', 'marina', 'Owner E2E')`;
  // İleri tarihli, notsuz kapalı gün: hazır adı okuyanın dilinde
  await sql`INSERT INTO special_days (date_from, date_to, kind, title, branch_id, created_by_name) VALUES (${addDays(gun, 10)}, ${addDays(gun, 12)}, 'kapali', ${closedSpecialTitle(null)}, 'marina', 'Owner E2E')`;
}

/** Personelin kendi istekleri: bekleyen düzeltme önerisi, onaylanan, sistemin kapattığı ve kapalı gün bildirimleri */
async function istekleriYaz(sql: postgres.Sql, gun: string, kisi: { id: number; ad: string }): Promise<void> {
  const db = drizzle(sql, { schema: sema }) as unknown as DB;
  const dun = addDays(gun, -1);
  const [rapor] = await db.select().from(sema.cashReports).where(and(eq(sema.cashReports.date, dun), eq(sema.cashReports.branchId, "marina")));
  const base = revisionDataOf(rapor);
  const { date: _gun, cashDiff: _fark, ...alanlar } = base;
  const payload = CorrectionPayload.parse({ date: dun, reportId: rapor.id, baseRevision: rapor.revision, base, baseCountedBy: null, proposed: { ...alanlar, countedCash: 1_250.5, countedBy: kisi.id, countedByName: kisi.ad }, gate: "kilitli" });
  const ortak = { requestedBy: kisi.id, requestedByName: kisi.ad };
  const karar = { reviewedByName: "Owner E2E", reviewedAt: new Date() };
  // Sonraki raporun Z no'su kapalı günün işaretini kaldırdı
  const bosluk = addDays(gun, -7);
  await db.delete(sema.staffRequests).where(eq(sema.staffRequests.requestedBy, kisi.id));
  await db.insert(sema.staffRequests).values([
    { ...ortak, kind: "kasa-duzeltme", subject: cashDaySubject(dun, "marina"), day: dun, title: correctionTitle(dun), payload, message: "Counted again" },
    { ...ortak, ...karar, kind: "kasa-cikan", subject: "cikan:1", day: dun, title: cashOutRequestTitle("duzelt", dun), payload: {}, status: "approved", reviewNote: "Checked with the slip" },
    { ...ortak, ...karar, kind: "foto-kaldir", subject: "foto:1", day: dun, title: photoRemovalTitle("kasa-z", dun), payload: {}, status: "superseded", reviewNote: istekNotuMetin.tr.fotografSilindi },
    { ...ortak, kind: "kapali-gun", subject: cashDaySubject(addDays(gun, 3), "marina"), day: addDays(gun, 3), title: closedTitle(addDays(gun, 3)), payload: {} },
    { ...ortak, ...karar, kind: "kapali-gun", subject: cashDaySubject(addDays(gun, -4), "marina"), day: addDays(gun, -4), title: closedTitle(addDays(gun, -4)), payload: {}, status: "revoked", reviewNote: istekNotuMetin.tr.isaretKalkti },
    { ...ortak, ...karar, kind: "kapali-gun", subject: cashDaySubject(bosluk, "marina"), day: bosluk, title: closedTitle(bosluk), payload: {}, status: "revoked", reviewNote: zBosluguMetin.tr.kalkti(zGapOf(bosluk, { date: addDays(bosluk, -1), zNo: "100" }, { date: addDays(bosluk, 1), zNo: "102" }, 0)!.text) },
  ]);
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
  await tohumla(sql, gun);
  await sql`UPDATE users SET locale = 'en', branch_id = CASE WHEN id = ${k.asil.id} THEN NULL ELSE 'marina' END WHERE id IN (${k.asil.id}, ${k.mudur.id}, ${k.personel.id})`;
  await istekleriYaz(sql, gun, k.personel);
  const raporGunu = addDays(gun, -4);
  await sql`DELETE FROM cash_reports WHERE date = ${raporGunu} AND branch_id = 'marina'`;
  await sql`DELETE FROM cash_outs WHERE store = 'Market E2E'`;

  // Kayıtta yazılı adlar ve notlar çevrilmez: ekranda geçince Türkçe sayılmaz
  const adlar = await sql<{ ad: string | null }[]>`
    SELECT name AS ad FROM products UNION SELECT category FROM ingredients UNION SELECT name FROM ingredients UNION SELECT package_desc FROM ingredients UNION SELECT supplier FROM ingredients UNION SELECT note FROM ingredients UNION SELECT name FROM count_groups UNION SELECT name FROM users UNION SELECT name FROM branches
    UNION SELECT name FROM expense_categories UNION SELECT supplier FROM invoices UNION SELECT name FROM suppliers UNION SELECT store FROM cash_outs UNION SELECT description FROM cash_outs UNION SELECT name FROM stock_extras
    UNION SELECT note FROM cash_reports UNION SELECT cash_out_note FROM cash_reports UNION SELECT submitted_by_name FROM cash_reports UNION SELECT reason FROM cash_counts UNION SELECT product_name FROM parasut_bill_lines
    UNION SELECT payload->>'reason' FROM staff_requests UNION SELECT payload->>'note' FROM staff_requests UNION SELECT requested_by_name FROM staff_requests UNION SELECT note FROM special_days UNION SELECT counted_by FROM stock_counts
    UNION SELECT sheet::text FROM modpos_cash_sheets`;
  const yazilar = [...new Set(adlar.map((x) => x.ad?.trim() ?? "").filter((x) => x.length > 2 && !x.startsWith("{")))].sort((x, y) => y.length - x.length);
  /** Föyün sözleri, iki harfli adlar ("Su") ve adın parçaları ("Ayşe") sözcük sözcük tanınır; öteki kayıtlar bütün olarak metinden çıkarılır */
  const PARCA = new Set(adlar.filter((x) => x.ad?.startsWith("{") || (x.ad && x.ad.trim().length < 3) || /^\p{Lu}\p{Ll}+ \p{Lu}\p{L}*$/u.test(x.ad ?? "")).flatMap((x) => sozcukler(x.ad!)).map((x) => x.toLocaleLowerCase("tr-TR")));
  /** Türkçe sözcükler ve Türkçe yazılmış sayılar ("1.250", "12,5"; tarih değil). Büyük harfli iki harf kaydın adının baş harfleridir */
  const kalanlar = (ham: string) => {
    let m = ham;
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
  const kisiyle = async (eposta: string, sube: string | null) => {
    const b = await tarayici.newContext({ viewport: { width: 1280, height: 900 }, locale: "tr-TR" });
    const s = await b.newPage();
    s.on("pageerror", (e: Error) => denetle(false, `sayfa hatası: ${e.message}`));
    await s.goto(`${BASE}/giris`, { waitUntil: "networkidle" });
    await girisYap(s, eposta, parola);
    if (sube) await b.addCookies([{ name: BRANCH_COOKIE, value: sube, url: BASE, sameSite: "Lax" }]);
    return { s, sec: (x: string) => b.addCookies([{ name: BRANCH_COOKIE, value: x, url: BASE, sameSite: "Lax" }]) };
  };
  const ac = async (s: Sayfa, yol: string) => {
    await s.goto(`${BASE}${yol}`, { waitUntil: "networkidle" });
    await durul(s);
  };
  const temiz = (m: string, ad: string) => {
    const kalan = kalanlar(m);
    denetle(m.trim() && !kalan.length, `${ad}: Türkçe sözcük ve sayı yok${kalan.length ? ` (${kalan.slice(0, 20).join(", ")})` : ""}`);
  };
  const ileti = (s: Sayfa) => s.evaluate<string>("[...document.querySelectorAll('[data-sonner-toast], [role=alert], [role=status]')].map((e) => e.innerText).join('\\n')");
  try {
    console.log("1. Kasa raporu (İngilizce yönetici, Marina)");
    const { s, sec } = await kisiyle(k.asil.eposta, "marina");
    const kutu = (ad: string) => `main [id$='k-${ad}']`;
    await ac(s, `/panel/kasa?gun=${raporGunu}`);
    temiz(await metin(s), "rapor formu");
    await s.fill(kutu("zTotal"), "1,5");
    await s.fill(kutu("cash"), "750.50");
    await s.fill(kutu("card"), "1,500");
    await s.fill(kutu("countedCash"), "1,250.50");
    await s.fill(kutu("openingCash"), "500").catch(() => {});
    await s.click("main button:has-text('Send the report')");
    denetle(await bekle(s, /can be read two ways/), "\"1,5\": iki türlü okunur, İngilizce soruldu");
    if (EKRAN) await s.screenshot({ path: join(EKRAN, "rapor-hata.png"), fullPage: true });
    temiz(await metin(s), "hatalı form");
    await s.fill(kutu("zTotal"), "2,250.50");
    await s.fill(kutu("note"), "Checked twice");
    await s.click("main button:has-text('Send the report')");
    let rapor: { z_total: string; card: string; counted_cash: string; note: string | null }[] = [];
    for (let i = 0; i < 60 && !rapor.length; i++) {
      rapor = await sql`SELECT z_total, card, counted_cash, note FROM cash_reports WHERE date = ${raporGunu} AND branch_id = 'marina'`;
      if (!rapor.length) await new Promise((r) => setTimeout(r, 250));
    }
    denetle(Number(rapor[0]?.z_total) === 2250.5 && Number(rapor[0]?.card) === 1500 && Number(rapor[0]?.counted_cash) === 1250.5, `"1,250.50" 1250,50 ve "1,500" 1500 olarak kaydedildi (${JSON.stringify(rapor[0] ?? null)})`);
    await durul(s);
    if (!rapor.length) console.log(`      ileti: ${(await ileti(s)).replace(/\n/g, " / ").slice(0, 400)}`);
    await ac(s, `/panel/kasa?gun=${raporGunu}`);
    denetle(/1,250\.50/.test(await metin(s)), "gönderilen rapor İngilizce yazımla");
    temiz(await metin(s), "gönderilen rapor");

    console.log("2. Kasadan çıkan");
    await ac(s, `/panel/kasa?gun=${gun}`);
    await s.click("main button:has-text('Add without a receipt'), main button:has-text('Add a cash-out')");
    await s.waitForSelector("dialog[open] #co-amount", { timeout: 15_000 });
    await s.fill("dialog[open] #co-amount", "1,125.50");
    await s.fill("dialog[open] #co-store", "Market E2E");
    // Harcamanın kategorisi seçilir (kişi seçmiş gibi: React'in dinlediği olayla)
    await s.evaluate("(() => { const x = document.querySelector('dialog[open] #co-cat'); if (!x || x.value) return; x.value = [...x.options].find((o) => o.value).value; x.dispatchEvent(new Event('change', { bubbles: true })); })()");
    temiz(await metin(s, "dialog[open]"), "kasadan çıkan penceresi");
    if (EKRAN) await s.screenshot({ path: join(EKRAN, "kasadan-cikan.png") });
    await s.click("dialog[open] button:has-text('Save')");
    let cikan: { amount: string }[] = [];
    for (let i = 0; i < 40 && !cikan.length; i++) {
      cikan = await sql`SELECT amount FROM cash_outs WHERE store = 'Market E2E' AND branch_id = 'marina'`;
      if (!cikan.length) await new Promise((r) => setTimeout(r, 250));
    }
    denetle(Number(cikan[0]?.amount) === 1125.5, `kasadan çıkan yazıldı (${JSON.stringify(cikan[0] ?? null)})`);
    temiz(await ileti(s).then((x) => x || "no message on the screen"), "bildirim");

    console.log("3. Stok sayımı ve Mal girişi");
    await ac(s, "/panel/sayim");
    const [kalem] = await sql<{ id: number; name: string }[]>`SELECT id, name FROM ingredients WHERE active AND count_unit = 'KG' ORDER BY id LIMIT 1`;
    await s.fill(`#count-${kalem.id}`, "1,5");
    denetle(await bekle(s, /can be read two ways/), "sayım kutusunda \"1,5\": iki türlü okunur");
    await s.fill(`#count-${kalem.id}`, "1.5");
    await s.click("button:has-text('Save count'), button:has-text('Save')");
    // Geçen ayla farkı büyük miktar kaydedilmeden önce sorulur
    if (await bekle(s, /Check before you save/)) {
      temiz(await metin(s, "dialog[open]"), "kaydetmeden önce sorusu");
      await s.click("dialog[open] button:has-text('Save anyway')");
    }
    let sayim: { qty: string }[] = [];
    for (let i = 0; i < 40 && !sayim.length; i++) {
      sayim = await sql`SELECT qty FROM stock_counts WHERE month = ${gun.slice(0, 7)} AND branch_id = 'marina' AND ingredient_id = ${kalem.id}`;
      if (!sayim.length) await new Promise((r) => setTimeout(r, 250));
    }
    denetle([1.5, 1500].includes(Number(sayim[0]?.qty)), `"1.5" KG sayıldı (${JSON.stringify(sayim[0] ?? null)})`);
    temiz(await metin(s), "kaydedilen sayım");
    // Süzgeç açıkken görünen sayaç ve birimi ("1 / 72 items")
    await s.fill("main input[placeholder='Search items']", kalem.name);
    denetle(await bekle(s, /\d+ \/ \d+ items/), "aranan kalemin sayacı İngilizce");
    temiz(await metin(s), "süzülmüş sayım");

    console.log("4. Ekranlar (İngilizce)");
    const { s: m } = await kisiyle(k.mudur.eposta, null);
    const { s: p } = await kisiyle(k.personel.eposta, null);
    const ay = gun.slice(0, 7);
    const KASA = ["/panel/kasa", `/panel/kasa?gun=${addDays(gun, -1)}`, `/panel/kasa?gun=${addDays(gun, -3)}`, `/panel/kasa?gun=${addDays(gun, -5)}`, `/panel/kasa?ay=${ay}`];
    const SAYIM = ["/panel/sayim", `/panel/sayim?ay=${addDays(`${ay}-01`, -1).slice(0, 7)}`, "/panel/sayim/tahmini", "/panel/sayim/mal-girisi", "/panel/sayim/eldeki"];
    const gezi: { ad: string; s: Sayfa; sube: string | null; yollar: string[] }[] = [
      { ad: "yönetici", s, sube: "marina", yollar: [...KASA, "/panel/kasa/teslim", ...SAYIM] },
      { ad: "yönetici (Tuzla)", s, sube: "tuzla", yollar: ["/panel/kasa", `/panel/kasa?gun=${addDays(gun, -6)}`, `/panel/kasa?ay=${ay}`, "/panel/kasa/teslim", "/panel/sayim", "/panel/sayim/eldeki", "/panel/sayim/gecmis-donem"] },
      // "Tümü": şube sorulur ya da şubeler yan yana; mağaza: kafe ekranlarının kapalı kartı
      { ad: "yönetici (Tümü)", s, sube: ALL_BRANCHES, yollar: ["/panel/kasa", `/panel/kasa?ay=${ay}`, "/panel/kasa/teslim", ...SAYIM] },
      { ad: "yönetici (mağaza)", s, sube: MAGAZA, yollar: ["/panel/kasa", `/panel/kasa?ay=${ay}`, "/panel/kasa/teslim", "/panel/sayim"] },
      { ad: "müdür", s: m, sube: null, yollar: [...KASA, ...SAYIM.slice(0, 4)] },
      { ad: "personel", s: p, sube: null, yollar: [...KASA.slice(0, 4), "/panel/sayim", "/panel/sayim/mal-girisi", "/panel/sayim/eldeki", "/panel/kasa/fiyatlar"] },
    ];
    for (const { ad, s: x, sube, yollar } of gezi) {
      if (sube) await sec(sube);
      for (const yol of yollar)
        for (const w of [1280, 768, 320]) {
          await x.setViewportSize({ width: w, height: 900 });
          await ac(x, yol);
          const [sw, cw] = await x.evaluate<[number, number]>("[document.documentElement.scrollWidth, document.documentElement.clientWidth]");
          denetle(sw <= cw, `${ad} ${yol} ${w} px: yatay taşma yok (${sw} / ${cw})`);
          if (EKRAN) await x.screenshot({ path: join(EKRAN, `${ad.replace(/\W+/g, "-")}${yol.replace(/\W+/g, "-")}-${w}.png`), fullPage: true });
          if (w === 1280) {
            // Katlı bölümler de açılır: gizli duran metin de okunur
            await x.evaluate("document.querySelectorAll('main details').forEach((d) => { d.open = true; })");
            temiz(await metin(x), `${ad} ${yol}`);
            temiz(await x.evaluate<string>("[...document.querySelectorAll('main [aria-label], main [placeholder], main [title]')].flatMap((e) => ['aria-label', 'placeholder', 'title'].map((a) => e.getAttribute(a) ?? '')).filter(Boolean).join('\\n') || 'no labels on this screen'"), `${ad} ${yol} etiketleri`);
          }
        }
    }

    await sec("marina");
    await ac(s, "/panel/kasa");
    denetle(/Café closed/.test(await metin(s)), "notsuz kapalı günün adı İngilizce");
    denetle(/Cash report correction/.test(await (async () => (await ac(p, `/panel/kasa?gun=${addDays(gun, -1)}`), metin(p)))()), "personelin bekleyen önerisi İngilizce adıyla");

    console.log("5. Dil form açıkken değişir");
    const acikGun = addDays(gun, -5);
    await sql`DELETE FROM special_days WHERE date_from = ${acikGun} AND branch_id = 'marina'`;
    await sql`DELETE FROM cash_reports WHERE date = ${acikGun} AND branch_id = 'marina'`;
    await sec("marina");
    await s.setViewportSize({ width: 1280, height: 900 });
    await ac(s, `/panel/kasa?gun=${acikGun}`);
    const deger = (ad: string) => s.evaluate<string>(`document.querySelector("${kutu(ad)}")?.value ?? ""`);
    /** Kişinin dili başka sekmede değişmiş gibi: kayıt değişir, açık sayfa yalnız sunucudan tazelenir */
    const dileGec = async (dil: "tr" | "en", baslik: RegExp) => {
      await sql`UPDATE users SET locale = ${dil} WHERE id = ${k.asil.id}`;
      await s.evaluate("window.next.router.refresh()");
      denetle(await bekle(s, baslik), `açık sayfa ${dil} oldu`);
      await durul(s);
    };
    await dileGec("tr", /Kasa raporu/);
    await s.fill(kutu("zTotal"), "1.250");
    await s.fill(kutu("cash"), "1,5");
    await dileGec("en", /Cash report/);
    denetle((await deger("zTotal")) === "1250" && (await deger("cash")) === "1.5", `"1.250" ve "1,5" İngilizcede aynı sayı (${await deger("zTotal")} / ${await deger("cash")})`);
    await s.fill(kutu("card"), "1,248.50");
    await dileGec("tr", /Kasa raporu/);
    denetle((await deger("cash")) === "1,5" && (await deger("card")) === "1248,5", `geri dönünce Türkçe yazım (${await deger("cash")} / ${await deger("card")})`);
    await dileGec("en", /Cash report/);
    await s.fill(kutu("countedCash"), "1.5");
    await s.fill(kutu("openingCash"), "0").catch(() => {});
    await s.fill(kutu("note"), "Checked twice");
    await s.click("main button:has-text('Send the report')");
    let acik: { z_total: string; cash: string; card: string }[] = [];
    for (let i = 0; i < 60 && !acik.length; i++) {
      acik = await sql`SELECT z_total, cash, card FROM cash_reports WHERE date = ${acikGun} AND branch_id = 'marina'`;
      if (!acik.length) await new Promise((r) => setTimeout(r, 250));
    }
    denetle(Number(acik[0]?.z_total) === 1250 && Number(acik[0]?.cash) === 1.5 && Number(acik[0]?.card) === 1248.5, `gönderilen tutarlar yazıldığı gibi (${JSON.stringify(acik[0] ?? null)})`);
    if (!acik.length) console.log(`      ileti: ${(await ileti(s)).replace(/\n/g, " / ").slice(0, 400)}`);

    console.log("6. Yönetici (seçimsiz)");
    await sql`UPDATE users SET locale = NULL WHERE id IN (${k.asil.id}, ${k.mudur.id}, ${k.personel.id})`;
    await sec("marina");
    await s.setViewportSize({ width: 1280, height: 900 });
    for (const [yol, ad] of [["/panel/kasa", "Kasa"], ["/panel/kasa/teslim", "Teslim defteri"], ["/panel/sayim", "Stok sayımı"], ["/panel/sayim/mal-girisi", "Mal girişi"], ["/panel/sayim/eldeki", "Eldeki stok"]] as const) {
      await ac(s, yol);
      denetle((await metin(s, "main h1")).includes(ad), `${yol}: başlık "${ad}"`);
    }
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
