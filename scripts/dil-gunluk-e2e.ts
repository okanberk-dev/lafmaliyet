/**
 * Günlük işlerin ekranları kişinin dilinde (docs/DIL.md), gerçek tarayıcıda; iki kafenin örnek kayıtlarıyla: Kontrol
 * listeleri, Vardiya, Personel, Karaoke, Hatırlatıcılar, Harcamalar, Sabit giderler, İşçilik / ciro ve personelin Yardım'ı.
 *
 * 1. İngilizce seçmiş personel kontrol listesini doldurur: madde işaretlenir; sayı maddesinde "1,5" iki türlü okunur diye
 *    sorulur, "4.5" 4,5 olarak kaydedilir. Karaokede yanlış açılmış sayacın silinmesini ister (Onaylar'a düşer).
 * 2. İngilizce seçmiş yönetici: sayacın sitedeki rezervasyonla çakışması İngilizce sorulur; harcama ("1,250.50"), avans
 *    ("1,500") ve ödeme ("1.5") İngilizce yazımla girilir, kayıttaki değer doğru. Sabit gider
 *    ("1,250.50") ve yatırım ("12,500") da öyle. Müdür vardiya yazar.
 * 3. Yönetici, müdür ve personel: ekranlarda, kayıtlardaki adlar dışında Türkçe sözcük ve Türkçe yazılmış sayı yok; 1280,
 *    768 ve 320 px'te yatay taşma yok. Sabit giderler'de resmi kiralı kira ve bu ay başlayıp biten kalemle: düğmeler dokunmatik
 *    telefonda (320, 360, 390 px) kartın, 1280 ve 1366 px'te tablonun içinde; telefonda bölüm başlıkları kesilmez.
 * 4. Dil seçmemiş yönetici: aynı ekranlar Türkçe (satır satır aynılık: scripts/dil-aynilik-e2e.ts, bu veritabanıyla da koşar).
 *
 *   dropdb --if-exists lm_dil_e2e && createdb lm_dil_e2e
 *   DATABASE_URL=postgres://localhost/lm_dil_e2e npx tsx scripts/predeploy.ts
 *   npx next build
 *   NODE_PATH=<playwright'ın node_modules'ü> E2E_DATABASE_URL=postgres://localhost/lm_dil_e2e npx tsx scripts/dil-gunluk-e2e.ts
 *
 * Seçenekler (ortam): E2E_PORT (3959), E2E_KANAL (chrome: kurulu Chrome), E2E_EKRAN (ekran görüntülerinin klasörü).
 */

import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import { ALL_BRANCHES, BRANCH_COOKIE } from "../src/lib/branches";
import { shiftMonth } from "../src/lib/calc/engine";
import { businessDate } from "../src/lib/cash-report";
import { sozcukler, turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { trClock } from "../src/lib/karaoke/session";
import type { DB } from "../src/server/db";
import * as sema from "../src/server/db/schema";
import { seedSubeAyrimi } from "../tests/helpers/sube-ayrimi-tohum";

import { durul, girisYap, hazirla, MAGAZA, sunucuAc, sunucuKapat, tarayiciAc, type Sayfa } from "./dil-e2e-ortak";
import { isLocalDbUrl } from "./test-db";

const DB_URL = process.env.E2E_DATABASE_URL?.trim() ?? "";
const PORT = Number(process.env.E2E_PORT ?? 3959);
const BASE = `http://localhost:${PORT}`;
const EKRAN = process.env.E2E_EKRAN?.trim() || null;
const LISTE = "Checks E2E";

let adim = 0;
const hatalar: string[] = [];
function denetle(kosul: unknown, metin: string): void {
  adim++;
  console.log(`  ${kosul ? "✓" : "✗"} ${metin}`);
  if (!kosul) hatalar.push(metin);
}

const metin = (s: Sayfa, secici = "main") => s.evaluate<string>(`document.querySelector(${JSON.stringify(secici)})?.innerText ?? ""`);
const bekle = (s: Sayfa, r: RegExp) => s.waitForFunction(`${r}.test(document.body.innerText)`, undefined, { timeout: 20_000 }).then(() => true, () => false);
/** Kayıt yazılana dek en çok 15 saniye bakılır */
async function satir<T>(oku: () => Promise<readonly T[]>): Promise<T | null> {
  for (let i = 0; i < 60; i++) {
    const r = await oku();
    if (r.length) return r[0];
    await new Promise((x) => setTimeout(x, 250));
  }
  return null;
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
    // Tohum kendi bağlantısıyla: drizzle bağlantının tarih yazımını değiştirir
    const tohum = postgres(DB_URL, { max: 2, onnotice: () => {} });
    await seedSubeAyrimi(drizzle(tohum, { schema: sema }) as unknown as DB, gun).finally(() => tohum.end());
  }
  await sql`UPDATE users SET locale = 'en' WHERE id IN (${k.asil.id}, ${k.mudur.id}, ${k.personel.id})`;

  // Kişinin listesi (biri işaret, biri sayı), süren ve silinecek sayaç, bir saat sonraki rezervasyon
  // Önceki koşunun doldurduğu listeler yanıtlarıyla silinir: aynı veritabanıyla yeniden koşar
  await sql`DELETE FROM checklist_runs WHERE template_id IN (SELECT id FROM checklist_templates WHERE name = ${LISTE})`;
  await sql`DELETE FROM checklist_templates WHERE name = ${LISTE}`;
  const [liste] = await sql<{ id: number }[]>`INSERT INTO checklist_templates (name, branch_id, opens_at, due_at, active_from) VALUES (${LISTE}, 'tuzla', '00:00', '23:59', now() - interval '3 days') RETURNING id`;
  await sql`INSERT INTO checklist_items (template_id, label, type, unit, min, max, sort_order) VALUES (${liste.id}, 'Doors open', 'check', NULL, NULL, NULL, 1), (${liste.id}, 'Fridge', 'number', '°C', 0, 8, 2)`;
  await sql`DELETE FROM karaoke_sessions WHERE external_id LIKE 'e2e-%' OR customer_name LIKE '%E2E'`;
  const oturum = async (ad: string, kaynak: string, bas: number, son: number) => {
    const b = new Date(Date.now() + bas * 60_000);
    return (
      await sql<{ id: number }[]>`INSERT INTO karaoke_sessions (external_id, source, date, starts_at, ends_at, customer_name, guests, created_by, created_at)
        VALUES (${kaynak === "site" ? `e2e-${ad}` : null}, ${kaynak}, ${trClock(b.getTime()).date}, ${b}, ${new Date(Date.now() + son * 60_000)}, ${ad}, 4, ${kaynak === "site" ? null : k.personel.ad}, ${b}) RETURNING id`
    )[0].id;
  };
  const sayac = await oturum("Group E2E", "panel", -30, 15);
  await oturum("Booking E2E", "site", 45, 165);
  await sql`DELETE FROM expense_entries WHERE description = 'Flyers E2E'`;
  await sql`DELETE FROM staff_advances WHERE note = 'Advance E2E'`;
  await sql`DELETE FROM reminders WHERE title = 'Internet E2E'`;
  await sql`DELETE FROM fixed_expenses WHERE name IN ('Alarm E2E', 'Shop rent E2E', 'New item E2E', 'Stopped item E2E')`;
  // En uzun satırlar: stopajlı kira; bu ay başlayan ve bu ay biten kalem (düzenle, durdur ya da devam ettir, sil)
  const buAy = gun.slice(0, 7);
  await sql`INSERT INTO fixed_expenses (name, section, period, amount, start_month, end_month, branch_id, sort_order, active, official_amount, official_basis, landlord_type) VALUES
    ('Shop rent E2E', 'kira', 'aylik', 200000, ${shiftMonth(buAy, -2)}, NULL, 'tuzla', 90, true, 200000, 'brut', 'sahis')`;
  for (const sube of ["tuzla", MAGAZA])
    await sql`INSERT INTO fixed_expenses (name, section, period, amount, start_month, end_month, branch_id, sort_order, active) VALUES
      ('New item E2E', 'genel', 'aylik', 3500, ${buAy}, NULL, ${sube}, 91, true), ('Stopped item E2E', 'genel', 'aylik', 3500, ${buAy}, ${buAy}, ${sube}, 92, true)`;
  await sql`DELETE FROM investments WHERE name = 'Sign E2E'`;

  // Kayıtta yazılı adlar ve notlar çevrilmez: ekranda geçince Türkçe sayılmaz
  const adlar = await sql<{ ad: string | null }[]>`
    SELECT name AS ad FROM users UNION SELECT name FROM branches UNION SELECT name FROM staff UNION SELECT person_name FROM shifts UNION SELECT note FROM staff_advances UNION SELECT created_by_name FROM staff_advances
    UNION SELECT name FROM checklist_templates UNION SELECT description FROM checklist_templates UNION SELECT label FROM checklist_items UNION SELECT section FROM checklist_items UNION SELECT hint FROM checklist_items UNION SELECT unit FROM checklist_items
    UNION SELECT name FROM expense_categories UNION SELECT invoice_category FROM expense_categories UNION SELECT description FROM expense_entries UNION SELECT name FROM fixed_expenses UNION SELECT note FROM fixed_expenses UNION SELECT name FROM investments UNION SELECT note FROM investments UNION SELECT date FROM investments UNION SELECT supplier FROM invoices UNION SELECT category FROM invoices UNION SELECT description FROM invoices
    UNION SELECT name FROM suppliers UNION SELECT title FROM reminders UNION SELECT note FROM reminders UNION SELECT name FROM notification_recipients UNION SELECT subject FROM notification_log UNION SELECT title FROM special_days
    UNION SELECT title FROM staff_requests UNION SELECT store FROM cash_outs UNION SELECT description FROM cash_outs UNION SELECT name FROM products UNION SELECT note FROM months`;
  const yazilar = [...new Set(adlar.map((x) => x.ad?.trim() ?? "").filter((x) => x.length > 2))].sort((x, y) => y.length - x.length);
  /** Kısa adlar ve adın parçaları ("Can") sözcük sözcük tanınır; öteki kayıtlar bütün olarak metinden çıkarılır */
  const PARCA = new Set(adlar.filter((x) => x.ad && (x.ad.trim().length < 3 || /^\p{Lu}[\p{Ll}\d]+ \p{Lu}\p{L}*$/u.test(x.ad))).flatMap((x) => sozcukler(x.ad!)).map((x) => x.toLocaleLowerCase("tr-TR")));
  /** Türkçe sözcükler ve Türkçe yazılmış sayılar ("1.250", "12,5"; tarih değil). Büyük harfli iki harf adın baş harfleridir */
  const kalanlar = (ham: string) => {
    let m = ham.replace(/\S+@\S+/g, " "); // gönderen adresi veridir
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
  const kisiyle = async (eposta: string, sube: string | null, ek: Record<string, unknown> = {}) => {
    const b = await tarayici.newContext({ viewport: { width: 1280, height: 900 }, locale: "tr-TR", ...ek });
    const s = await b.newPage();
    s.on("pageerror", (e: Error) => denetle(false, `sayfa hatası: ${e.message}`));
    await s.goto(`${BASE}/giris`, { waitUntil: "networkidle" });
    await girisYap(s, eposta, parola);
    const sec = (x: string) => b.addCookies([{ name: BRANCH_COOKIE, value: x, url: BASE, sameSite: "Lax" }]);
    if (sube) await sec(sube);
    return { s, sec };
  };
  const ac = async (s: Sayfa, yol: string) => {
    await s.goto(`${BASE}${yol}`, { waitUntil: "networkidle" });
    await durul(s);
  };
  const temiz = (m: string, ad: string) => {
    const kalan = [...new Set(kalanlar(m))];
    denetle(m.trim() && !kalan.length, `${ad}: Türkçe sözcük ve sayı yok${kalan.length ? ` (${kalan.slice(0, 20).join(", ")})` : ""}`);
  };
  const ileti = async (s: Sayfa, ad: string) => temiz((await s.evaluate<string>("[...document.querySelectorAll('[data-sonner-toast], [role=alert], [role=status]')].map((e) => e.innerText).join('\\n')")) || "no message on the screen", ad);
  const cek = async (s: Sayfa, ad: string) => void (EKRAN && (await s.screenshot({ path: join(EKRAN, `${ad}.png`), fullPage: true })));
  try {
    console.log("1. Personel (İngilizce): kontrol listesi ve silme isteği");
    const { s: p } = await kisiyle(k.personel.eposta, null);
    await ac(p, `/panel/kontrol/${liste.id}`);
    await p.click("main li:has-text('Doors open') button:has-text('Done'), main section button:has-text('Done')");
    await bekle(p, /Undo/);
    await p.fill("main input[aria-label='Fridge']", "1,5");
    await p.click("main form:has(input[aria-label='Fridge']) button:has-text('Save')");
    denetle(await bekle(p, /can be read two ways/), "sayı maddesinde \"1,5\": iki türlü okunur, İngilizce soruldu");
    await cek(p, "kontrol-sayi");
    await p.fill("main input[aria-label='Fridge']", "4.5");
    await p.click("main form:has(input[aria-label='Fridge']) button:has-text('Save')");
    denetle(await bekle(p, /complete\. Thank you|Completed/), "liste tamamlandı, iletisi İngilizce");
    const deger = await satir(() => sql<{ value: number }[]>`SELECT e.value FROM checklist_answers e JOIN checklist_runs r ON r.id = e.run_id WHERE r.template_id = ${liste.id} AND r.date = ${gun} AND e.value IS NOT NULL`);
    denetle(Number(deger?.value) === 4.5, `"4.5" 4,5 olarak kaydedildi (${JSON.stringify(deger)})`);
    temiz(await metin(p), "dolu liste");
    await ac(p, "/panel/karaoke");
    await p.click("main li:has-text('Group E2E') button:has-text('Ask to delete')");
    await p.waitForSelector(`dialog[open] #ks-sil-neden-${sayac}`, { timeout: 15_000 });
    temiz(await metin(p, "dialog[open]"), "silme isteği penceresi");
    await cek(p, "karaoke-istek");
    await p.fill(`dialog[open] #ks-sil-neden-${sayac}`, "Started twice");
    await p.click("dialog[open] button:has-text('Ask to delete')");
    const istek = await satir(() => sql<{ status: string }[]>`SELECT status FROM staff_requests WHERE requested_by = ${k.personel.id} AND kind LIKE 'karaoke%' AND message = 'Started twice'`);
    denetle(istek?.status === "pending", "silme isteği yöneticiye gitti");
    await ileti(p, "istek iletisi");

    console.log("2. Yönetici ve müdür (İngilizce): çakışma, harcama, avans, ödeme, vardiya");
    const { s, sec } = await kisiyle(k.asil.eposta, "tuzla");
    await ac(s, "/panel/karaoke");
    await s.fill("#ks-ozel", "90");
    await s.fill("#ks-ad", "Walk-in E2E");
    denetle(await bekle(s, /The timer ends at \d{2}:\d{2}/), "başlatmadan önce çakışma uyarısı İngilizce");
    await s.click("main button:has-text('Start 1')");
    await s.waitForSelector("dialog[open]", { timeout: 20_000 });
    const soru = await metin(s, "dialog[open]");
    denetle(/Booking E2E/.test(soru), "çakışma penceresi rezervasyonu söylüyor");
    temiz(soru, "çakışma penceresi");
    await cek(s, "karaoke-cakisma");
    denetle(!(await sql`SELECT 1 FROM karaoke_sessions WHERE customer_name = 'Walk-in E2E'`).length, "sorulmadan sayaç başlamadı");
    await s.click("dialog[open] button:has-text('Start anyway')");
    denetle(await satir(() => sql`SELECT 1 FROM karaoke_sessions WHERE customer_name = 'Walk-in E2E'`), "onaylanınca sayaç başladı");
    await ileti(s, "sayaç iletisi");

    await ac(s, "/panel/harcamalar");
    await s.fill("#x-desc", "Flyers E2E");
    await s.fill("#x-amt", "1,5");
    await s.click("main form:has(#x-amt) button[type=submit]");
    denetle(await bekle(s, /can be read two ways/), "harcamada \"1,5\": iki türlü okunur");
    await s.fill("#x-amt", "1,250.50");
    await s.click("main form:has(#x-amt) button[type=submit]");
    const harcama = await satir(() => sql<{ amount: number }[]>`SELECT amount FROM expense_entries WHERE description = 'Flyers E2E'`);
    denetle(Number(harcama?.amount) === 1250.5, `"1,250.50" 1250,50 olarak kaydedildi (${JSON.stringify(harcama)})`);
    await ileti(s, "harcama iletisi");

    await ac(s, "/panel/personel/avans");
    await s.click("main button:has-text('Give advance')");
    await s.waitForSelector("dialog[open] #avans-tutar", { timeout: 15_000 });
    temiz(await metin(s, "dialog[open]"), "avans penceresi");
    await s.evaluate("(() => { const x = document.querySelector('dialog[open] #avans-kisi'); x.value = [...x.options].find((o) => o.value).value; x.dispatchEvent(new Event('change', { bubbles: true })); })()");
    await s.fill("dialog[open] #avans-not", "Advance E2E");
    await s.fill("dialog[open] #avans-tutar", "1,500");
    await s.click("dialog[open] button:has-text('Save')");
    const avans = await satir(() => sql<{ amount: number }[]>`SELECT amount FROM staff_advances WHERE note = 'Advance E2E'`);
    denetle(Number(avans?.amount) === 1500, `"1,500" 1500 olarak kaydedildi (${JSON.stringify(avans)})`);
    await ileti(s, "avans iletisi");

    await ac(s, "/panel/hatirlaticilar");
    await s.click("main button:has-text('Add payment')");
    await s.waitForSelector("dialog[open] button:has-text('Custom')", { timeout: 15_000 });
    temiz(await metin(s, "dialog[open]"), "hazır ödemeler penceresi");
    await s.click("dialog[open] button:has-text('Custom')");
    await s.waitForSelector("dialog[open] input[id$='-title']", { timeout: 15_000 });
    temiz(await metin(s, "dialog[open]"), "ödeme penceresi");
    await cek(s, "odeme-penceresi");
    await s.fill("dialog[open] input[id$='-title']", "Internet E2E");
    await s.fill("dialog[open] input[id$='-amount']", "1.5");
    await s.fill("dialog[open] input[id$='-due']", gun);
    await s.click("dialog[open] button[type=submit]");
    const odeme = await satir(() => sql<{ amount: number }[]>`SELECT amount FROM reminders WHERE title = 'Internet E2E'`);
    denetle(Number(odeme?.amount) === 1.5, `"1.5" 1,5 olarak kaydedildi (${JSON.stringify(odeme)})`);
    await ileti(s, "ödeme iletisi");

    await ac(s, "/panel/giderler");
    await s.click("main button:has-text('Add expense')");
    await s.waitForSelector("dialog[open] input[id$='-a']", { timeout: 15_000 });
    temiz(await metin(s, "dialog[open]"), "gider penceresi");
    await cek(s, "gider-penceresi");
    await s.fill("dialog[open] input[id$='-n']", "Alarm E2E");
    await s.fill("dialog[open] input[id$='-a']", "1.250");
    await s.click("dialog[open] button[type=submit]");
    denetle(await bekle(s, /can be read two ways/), "sabit giderde \"1.250\": iki türlü okunur");
    await s.fill("dialog[open] input[id$='-a']", "1,250.50");
    // Şube sorulan formda ilk gerçek seçenek
    await s.evaluate("(() => { const x = document.querySelector('dialog[open] select[id$=\"-b\"]'); if (!x || x.value) return; x.value = [...x.options].find((o) => o.value).value; x.dispatchEvent(new Event('change', { bubbles: true })); })()");
    await s.click("dialog[open] button[type=submit]");
    const gider = await satir(() => sql<{ amount: number }[]>`SELECT amount FROM fixed_expenses WHERE name = 'Alarm E2E'`);
    denetle(Number(gider?.amount) === 1250.5, `"1,250.50" 1250,50 olarak kaydedildi (${JSON.stringify(gider)})`);
    await ileti(s, "gider iletisi");
    await ac(s, "/panel/giderler");
    await s.click("main button:has-text('Add investment')");
    await s.waitForSelector("dialog[open] input[id$='-a']", { timeout: 15_000 });
    temiz(await metin(s, "dialog[open]"), "yatırım penceresi");
    await s.fill("dialog[open] input[id$='-n']", "Sign E2E");
    await s.fill("dialog[open] input[id$='-a']", "12,500");
    await s.evaluate("(() => { const x = document.querySelector('dialog[open] select[id$=\"-b\"]'); if (!x || x.value) return; x.value = [...x.options].find((o) => o.value).value; x.dispatchEvent(new Event('change', { bubbles: true })); })()");
    await s.click("dialog[open] button[type=submit]");
    const yatirim = await satir(() => sql<{ amount: number }[]>`SELECT amount FROM investments WHERE name = 'Sign E2E'`);
    denetle(Number(yatirim?.amount) === 12500, `"12,500" 12500 olarak kaydedildi (${JSON.stringify(yatirim)})`);
    await ileti(s, "yatırım iletisi");

    const { s: m } = await kisiyle(k.mudur.eposta, null);
    await ac(m, "/panel/vardiya");
    await m.click("main [role=group] button[aria-pressed=false]");
    await m.click("button:has-text('Save')");
    const vardiya = await satir(() => sql`SELECT 1 FROM shifts WHERE branch_id = 'tuzla' AND updated_by_name = ${k.mudur.ad}`);
    denetle(vardiya, "müdürün seçtiği vardiya kaydedildi");
    await ileti(m, "vardiya iletisi");

    console.log("3. Ekranlar (İngilizce)");
    const ay = gun.slice(0, 7);
    const GUNLUK = ["/panel/kontrol", `/panel/kontrol/${liste.id}`, "/panel/kontrol/gecmis", "/panel/vardiya", "/panel/karaoke", "/panel/yardim/personel"];
    const YONETICI = [
      ...GUNLUK,
      "/panel/kontrol/duzenle",
      `/panel/kontrol/duzenle/${liste.id}`,
      "/panel/karaoke/doluluk",
      "/panel/personel",
      "/panel/personel/belgeler",
      "/panel/personel/avans",
      "/panel/hatirlaticilar",
      "/panel/hatirlaticilar/nakit",
      "/panel/harcamalar",
      `/panel/harcamalar?ay=${ay}`,
      "/panel/giderler",
      "/panel/raporlar/iscilik",
    ];
    const gezi: { ad: string; s: Sayfa; sube: string | null; yollar: string[] }[] = [
      { ad: "yönetici", s, sube: "tuzla", yollar: YONETICI },
      { ad: "yönetici (Marina)", s, sube: "marina", yollar: ["/panel/kontrol", "/panel/vardiya", "/panel/karaoke", "/panel/personel/avans", "/panel/raporlar/iscilik"] },
      { ad: "yönetici (Tümü)", s, sube: ALL_BRANCHES, yollar: ["/panel/kontrol", "/panel/vardiya", "/panel/personel", "/panel/personel/avans", "/panel/hatirlaticilar", "/panel/hatirlaticilar/nakit", "/panel/harcamalar", "/panel/giderler", "/panel/raporlar/iscilik"] },
      { ad: "yönetici (mağaza)", s, sube: MAGAZA, yollar: ["/panel/kontrol", "/panel/kontrol/duzenle", "/panel/vardiya", "/panel/karaoke", "/panel/personel", "/panel/personel/belgeler", "/panel/hatirlaticilar", "/panel/hatirlaticilar/nakit", "/panel/harcamalar", "/panel/giderler", "/panel/raporlar/iscilik", "/panel/yardim/personel"] },
      { ad: "müdür", s: m, sube: null, yollar: [...GUNLUK, "/panel/raporlar/iscilik"] },
      { ad: "personel", s: p, sube: null, yollar: GUNLUK },
    ];
    for (const { ad, s: x, sube, yollar } of gezi) {
      if (sube) await sec(sube);
      for (const yol of yollar)
        for (const w of [1280, 768, 320]) {
          await x.setViewportSize({ width: w, height: 900 });
          await ac(x, yol);
          const [sw, cw] = await x.evaluate<[number, number]>("[document.documentElement.scrollWidth, document.documentElement.clientWidth]");
          denetle(sw <= cw, `${ad} ${yol} ${w} px: yatay taşma yok (${sw} / ${cw})`);
          await cek(x, `${ad.replace(/\W+/g, "-")}${yol.replace(/\W+/g, "-")}-${w}`);
          if (w !== 1280) continue;
          // Katlı bölümler de açılır: gizli duran metin de okunur
          await x.evaluate("document.querySelectorAll('main details').forEach((d) => { d.open = true; })");
          temiz(await metin(x), `${ad} ${yol}`);
          temiz(await x.evaluate<string>("[...document.querySelectorAll('main [aria-label], main [placeholder], main [title]')].flatMap((e) => ['aria-label', 'placeholder', 'title'].map((a) => e.getAttribute(a) ?? '')).filter(Boolean).join('\\n') || 'no labels on this screen'"), `${ad} ${yol} etiketleri`);
        }
    }

    // Dokunmatik telefonda düğmeler 44 px'tir: hap ile yan yana sığmayan düğmeler karttan taşmaz. Tabloda da kaydırmadan görünürler
    const { s: t, sec: tsec } = await kisiyle(k.asil.eposta, "tuzla", { isMobile: true, hasTouch: true });
    /** Düğmelerin kabının sağ kenarını en çok aştığı yer (px); görünen düğme yoksa null */
    const tasan = (x: Sayfa, kap: string, pay: number) =>
      x.evaluate<number | null>(`(() => { const o = [...document.querySelectorAll("main ${kap} button[aria-label]")].filter((b) => b.offsetParent).map((b) => b.getBoundingClientRect().right - (b.closest("${kap}").getBoundingClientRect().right - ${pay})); return o.length ? Math.round(Math.max(...o)) : null; })()`);
    /** Telefon listesinin görünen bölüm başlıkları: kaç tane, hangilerinin adı yerine sığmıyor */
    const kesilen = (x: Sayfa) =>
      x.evaluate<[number, string[]]>(`(() => { const o = [...document.querySelectorAll("main section[aria-label] > div:first-child .truncate")].filter((b) => b.offsetParent); return [o.length, o.filter((b) => b.scrollWidth > b.clientWidth).map((b) => b.textContent)]; })()`);
    for (const sube of ["tuzla", MAGAZA]) {
      await tsec(sube);
      for (const w of [320, 360, 390]) {
        await t.setViewportSize({ width: w, height: 800 });
        await ac(t, "/panel/giderler");
        const [sw, fark] = [await t.evaluate<number>("document.documentElement.scrollWidth"), await tasan(t, "li.px-5", 20)];
        denetle(sw <= w && fark !== null && fark <= 0, `Sabit giderler (${sube}) ${w} px, dokunmatik: düğmeler kartın içinde (sayfa ${sw}, fark ${fark})`);
        const [baslik, kesik] = await kesilen(t);
        denetle(baslik > 0 && !kesik.length, `Sabit giderler (${sube}) ${w} px: bölüm başlıkları kesilmez (${baslik} başlık${kesik.length ? `, kesilen: ${kesik.join(", ")}` : ""})`);
        await cek(t, `giderler-dokunmatik-${sube}-${w}`);
      }
      await sec(sube);
      for (const w of [1280, 1366]) {
        await s.setViewportSize({ width: w, height: 900 });
        await ac(s, "/panel/giderler");
        const fark = await tasan(s, ".overflow-x-auto", 0);
        denetle(fark !== null && fark <= 0, `Sabit giderler (${sube}) ${w} px: tablonun düğmeleri kaydırmadan görünür (fark ${fark})`);
        await cek(s, `giderler-tablo-${sube}-${w}`);
      }
    }

    console.log("4. Yönetici (seçimsiz)");
    await sql`UPDATE users SET locale = NULL WHERE id IN (${k.asil.id}, ${k.mudur.id}, ${k.personel.id})`;
    await sec("tuzla");
    await s.setViewportSize({ width: 1280, height: 900 });
    for (const [yol, ad] of [["/panel/kontrol", "Kontrol listeleri"], ["/panel/vardiya", "Vardiya"], ["/panel/karaoke", "Karaoke"], ["/panel/personel", "Maaşlar"], ["/panel/hatirlaticilar", "Ödemeler"], ["/panel/harcamalar", "Aylık harcamalar"], ["/panel/giderler", "Sabit giderler"], ["/panel/raporlar/iscilik", "İşçilik / ciro"]] as const) {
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
