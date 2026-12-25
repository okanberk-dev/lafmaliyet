/**
 * Bugün, Genel bakış, Onaylar, Zayi & ikram ve Siparişler kişinin dilinde (docs/DIL.md), gerçek tarayıcıda; başlangıç verisiyle.
 *
 * 1. İngilizce seçmiş müdür: Onaylar İngilizce; kasadan çıkan isteğini onaylar, zayi isteğini notla reddeder, ileti İngilizce,
 *    karar veritabanında; başkasının karara bağladığı isteği onaylamak isteyince hata İngilizce.
 * 2. Personelin gördüğü sonuç dil seçmediyse Türkçe; isteğin kayıttaki başlığı dile göre değişmez.
 * 3. İngilizce seçmiş yönetici, müdür ve personel: ekranlarında, kayıtlardaki adlar dışında Türkçe sözcük ve sayı yok;
 *    1280, 768 ve 320 px'te yatay taşma yok.
 *    Ay sonu tahmini kartı (iki ekranda), hedef kâr penceresi ve İçgörüler dolu; İngilizce yazılan hedef aynı sayı kaydedilir.
 * 4. Dil seçmemiş yönetici: aynı ekranlar Türkçe.
 *
 *   dropdb --if-exists lm_dil_e2e && createdb lm_dil_e2e
 *   DATABASE_URL=postgres://localhost/lm_dil_e2e npx tsx scripts/predeploy.ts
 *   npx next build
 *   NODE_PATH=<playwright'ın node_modules'ü> E2E_DATABASE_URL=postgres://localhost/lm_dil_e2e npx tsx scripts/dil-onay-e2e.ts
 *
 * Seçenekler (ortam): E2E_PORT (3955), E2E_KANAL (chrome: kurulu Chrome), E2E_EKRAN (ekran görüntülerinin klasörü).
 */

import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import postgres from "postgres";

import { PROFIT_TARGET_KEY } from "../src/lib/ay-sonu-hedef";
import { cashOutRequestTitle } from "../src/lib/cash-out-requests";
import { businessDate } from "../src/lib/cash-report";
import { addDays } from "../src/lib/reminders";
import { sozcukler, turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";

import { durul, girisYap, hazirla, sunucuAc, sunucuKapat, tarayiciAc, type Sayfa } from "./dil-e2e-ortak";
import { isLocalDbUrl } from "./test-db";

const DB_URL = process.env.E2E_DATABASE_URL?.trim() ?? "";
const PORT = Number(process.env.E2E_PORT ?? 3955);
const BASE = `http://localhost:${PORT}`;
const EKRAN = process.env.E2E_EKRAN?.trim() || null;
const EKRANLAR = ["/panel", "/panel/bugun", "/panel/onaylar", "/panel/zayi", "/panel/siparisler"] as const;

let adim = 0;
const hatalar: string[] = [];
function denetle(kosul: unknown, metin: string): void {
  adim++;
  console.log(`  ${kosul ? "✓" : "✗"} ${metin}`);
  if (!kosul) hatalar.push(metin);
}

const metin = (s: Sayfa, secici = "main") => s.evaluate<string>(`document.querySelector(${JSON.stringify(secici)})?.innerText ?? ""`);
const bekle = (s: Sayfa, r: RegExp) => s.waitForFunction(`${r}.test(document.body.innerText)`, undefined, { timeout: 20_000 }).then(() => true, () => false);

async function main() {
  if (!isLocalDbUrl(DB_URL)) {
    console.error("E2E_DATABASE_URL bu bilgisayardaki, göçleri uygulanmış bir Postgres olmalı: deneme şube, kişi ve istek yazar.");
    process.exit(2);
  }
  if (EKRAN) mkdirSync(EKRAN, { recursive: true });
  const sql = postgres(DB_URL, { max: 2, onnotice: () => {} });
  const parola = randomBytes(18).toString("base64url");
  const k = await hazirla(sql, parola);
  await sql`UPDATE users SET locale = 'en' WHERE id IN (${k.mudur.id}, ${k.asil.id})`;

  // Kayıtlarda yazılı adlar çevrilmez: ekranda geçince Türkçe sayılmaz
  const adlar = await sql<{ ad: string | null }[]>`
    SELECT name AS ad FROM products UNION SELECT category FROM ingredients UNION SELECT name FROM ingredients UNION SELECT name FROM fixed_expenses
    UNION SELECT name FROM expense_categories UNION SELECT supplier FROM invoices UNION SELECT name FROM categories UNION SELECT title FROM reminders UNION SELECT name FROM branches
    UNION SELECT name FROM checklist_templates UNION SELECT label FROM checklist_items`;
  const KAYIT = new Set(adlar.flatMap((x) => sozcukler(x.ad ?? "")).map((x) => x.toLocaleLowerCase("tr-TR")));
  /** Türkçe sözcükler ve Türkçe yazılmış sayılar ("1.250", "12,5"; tarih ve sürüm değil). İki harfli büyük dizi kaydın adının baş harfleridir */
  const kalanlar = (m: string) => [
    ...turkceKalanlar(m, TURKCE_ASCII).filter((x) => !KAYIT.has(x.toLocaleLowerCase("tr-TR")) && !/^\p{Lu}{1,2}$/u.test(x)),
    ...(m.match(/(?<![\d.,])\d{1,3}(?:\.\d{3})+(?![\d.])|(?<![\d.,])\d+,\d{1,2}(?!\d)/g) ?? []),
  ];

  const gun = businessDate();
  await sql`DELETE FROM staff_requests WHERE requested_by = ${k.personel.id}`;
  await sql`DELETE FROM cash_outs WHERE store IN ('Market E2E', 'Bakery E2E')`;
  const [kategori] = await sql<{ id: number }[]>`SELECT id FROM expense_categories WHERE active AND name LIKE 'Bak%' ORDER BY id LIMIT 1`;
  const satir = (yer: string, tutar: number) => ({ kind: "harcama", amount: tutar, store: yer, description: null, receiptDate: null, receiptNo: null, vat: null, docType: "yok", categoryId: kategori.id, photoId: null });
  const istek = async (tur: string, konu: string, baslik: string, yuk: Record<string, unknown>) =>
    (
      await sql<{ id: number }[]>`INSERT INTO staff_requests (kind, subject, day, title, payload, requested_by, requested_by_name)
        VALUES (${tur}, ${konu}, ${gun}, ${baslik}, ${sql.json(yuk as postgres.JSONValue)}, ${k.personel.id}, ${k.personel.ad}) RETURNING id`
    )[0].id;
  const cikan = (yer: string, tutar: number) =>
    istek("kasa-cikan", `cikan-yeni:${yer}`, cashOutRequestTitle("ekle", gun), { op: "ekle", day: gun, cashOutId: null, line: satir(yer, tutar), before: null, branchId: "tuzla" });
  const onaylanacak = await cikan("Market E2E", 125);
  const yarisan = await cikan("Bakery E2E", 60);
  const zayi = await istek("zayi-gec", "zayi-yeni:e2e", "Zayi isteği", { date: gun, kind: "zayi", productId: null, ingredientId: null, name: "Muffin E2E", unit: "adet", factor: 1, qty: 2, reason: null, note: null, branchId: "tuzla" });
  // Dolu ekran: iki günün kasa raporu (dünkünün farkı ve açılışı tutmuyor), günün zayi kaydı ve silinmesi istenen kayıt
  await sql`DELETE FROM waste_entries WHERE name LIKE '%E2E'`;
  const [fire] = await sql<{ id: number; created_at: Date }[]>`
    INSERT INTO waste_entries (date, kind, name, qty, unit, created_by, created_by_name, branch_id) VALUES (${gun}, 'zayi', 'Scone E2E', 1.5, 'adet', ${k.personel.id}, ${k.personel.ad}, 'tuzla') RETURNING id, created_at`;
  await istek("zayi-sil", `zayi:${fire.id}`, "Zayi isteği", {
    entryId: fire.id,
    entry: { date: gun, kind: "zayi", name: "Scone E2E", qty: 1.5, unit: "adet", reason: null, note: null, createdBy: k.personel.id, createdByName: k.personel.ad, createdAt: fire.created_at.toISOString() },
  });
  for (const [once, z, acilis, devir, fark] of [[2, 12500, 1000, 1500, 0], [1, 14250.5, 1200, 1500, -25.5]] as const)
    await sql`INSERT INTO cash_reports (date, branch_id, z_no, receipts, z_total, cash, card, opening_cash, counted_cash, handed_over, bank_pos, cash_diff, submitted_by, submitted_by_name)
      VALUES (${addDays(gun, -once)}, 'tuzla', ${`E2E-${once}`}, 120, ${z}, 4000, ${z - 4000}, ${acilis}, ${devir + 3000 + fark}, 3000, ${z - 4000}, ${fark}, ${k.personel.id}, ${k.personel.ad}) ON CONFLICT DO NOTHING`;
  // Ay sonu tahmini ve İçgörüler dolsun: iki aylık kasa raporu, son haftası düşük
  for (let once = 3; once <= 62; once++) {
    const z = (once <= 8 ? 9000 : 18000) + (once % 7) * 350.5;
    await sql`INSERT INTO cash_reports (date, branch_id, z_no, receipts, z_total, cash, card, opening_cash, counted_cash, handed_over, bank_pos, cash_diff, submitted_by, submitted_by_name)
      VALUES (${addDays(gun, -once)}, 'tuzla', ${`E2E-${once}`}, ${once <= 8 ? 70 : 130}, ${z}, 4000, ${z - 4000}, 1500, 5500, 4000, ${z - 4000}, 0, ${k.personel.id}, ${k.personel.ad}) ON CONFLICT DO NOTHING`;
  }
  const durum = async (id: number) => (await sql<{ status: string; review_note: string | null; title: string }[]>`SELECT status, review_note, title FROM staff_requests WHERE id = ${id}`)[0];

  const sunucu = await sunucuAc(process.cwd(), PORT, DB_URL, randomBytes(32).toString("hex"));
  const tarayici = await tarayiciAc();
  const kisiyle = async (eposta: string) => {
    const b = await tarayici.newContext({ viewport: { width: 1280, height: 900 }, locale: "tr-TR" });
    const s = await b.newPage();
    s.on("pageerror", (e: Error) => denetle(false, `sayfa hatası: ${e.message}`));
    await s.goto(`${BASE}/giris`, { waitUntil: "networkidle" });
    await girisYap(s, eposta, parola);
    return s;
  };
  const ac = async (s: Sayfa, yol: string) => {
    await s.goto(`${BASE}${yol}`, { waitUntil: "networkidle" });
    await durul(s);
  };
  try {
    console.log("1. Müdür (İngilizce): onay, ret ve geç kalınan karar");
    const s = await kisiyle(k.mudur.eposta);
    await ac(s, "/panel/onaylar");
    const ilk = await metin(s);
    // İsteğin başlığı kayıttır (docs/DIL.md): son kararlar listesinde yazıldığı gibi durur
    for (const b of [cashOutRequestTitle("ekle", gun), "Zayi isteği"]) sozcukler(b).forEach((x) => KAYIT.add(x.toLocaleLowerCase("tr-TR")));
    denetle(/Approvals/.test(ilk) && /Market E2E/.test(ilk) && /Muffin E2E/.test(ilk), "Onaylar İngilizce, üç istek görünüyor");
    denetle(!kalanlar(ilk).length, `Onaylar: Türkçe sözcük yok${kalanlar(ilk).length ? ` (${kalanlar(ilk).slice(0, 12).join(", ")})` : ""}`);
    if (EKRAN) await s.screenshot({ path: join(EKRAN, "onaylar-en.png"), fullPage: true });
    await s.click(`#istek-${onaylanacak} button:has-text('Approve')`);
    denetle(await bekle(s, /Line added to cash out/), "onay iletisi İngilizce");
    denetle((await durum(onaylanacak)).status === "approved", "istek onaylandı");
    denetle((await sql`SELECT 1 FROM cash_outs WHERE date = ${gun} AND branch_id = 'tuzla' AND store = 'Market E2E' AND amount = 125`).length === 1, "satır şubenin kasasına yazıldı");
    await sql`UPDATE staff_requests SET status = 'rejected', reviewed_by_name = 'Owner E2E', version = version + 1 WHERE id = ${yarisan}`;
    await s.click(`#istek-${yarisan} button:has-text('Approve')`).catch(() => {});
    await new Promise((r) => setTimeout(r, 2_500));
    const uyari = await s.evaluate<string>("[...document.querySelectorAll('[data-sonner-toast], [role=alert], [role=status]')].map((e) => e.innerText).join('\\n')");
    denetle(uyari.trim().length > 0 && !kalanlar(uyari).length, `karara bağlanmış istek: ileti İngilizce ("${uyari.trim().split("\n").slice(-2).join(" ").slice(0, 120)}")`);
    denetle((await sql`SELECT 1 FROM cash_outs WHERE store = 'Bakery E2E'`).length === 0, "ikinci karar uygulanmadı");
    await ac(s, "/panel/onaylar");
    await s.fill(`#istek-${zayi} textarea`, "Counted already");
    await s.click(`#istek-${zayi} button:has-text('Reject')`);
    denetle(await bekle(s, /rejected/i), "ret iletisi İngilizce");
    const z = await durum(zayi);
    denetle(z.status === "rejected" && z.review_note === "Counted already", "istek notla reddedildi");
    denetle((await durum(onaylanacak)).title === cashOutRequestTitle("ekle", gun), "isteğin kayıttaki başlığı Türkçe kaldı");

    console.log("2. Personel (dil seçmemiş): sonuç Türkçe");
    const p = await kisiyle(k.personel.eposta);
    await ac(p, "/panel/kasa");
    denetle(/Kasa/.test(await metin(p)) && /onayland/i.test(await metin(p, "body")), "Kasa'da isteğin sonucu Türkçe");

    console.log("3. Yönetici, müdür ve personel (İngilizce)");
    await sql`UPDATE users SET locale = 'en' WHERE id = ${k.personel.id}`;
    const y = await kisiyle(k.asil.eposta);
    const aylar = await sql<{ month: string }[]>`SELECT DISTINCT month FROM months ORDER BY month DESC LIMIT 2`;
    const GUNLUK = ["/panel/bugun", "/panel/zayi", "/panel/siparisler"];
    const gezi = [
      { ad: "yönetici", s: y, yollar: [...EKRANLAR, `/panel/zayi?ay=${gun.slice(0, 7)}`, ...aylar.map((a) => `/panel?ay=${a.month}`)] },
      { ad: "müdür", s, yollar: [...GUNLUK, "/panel/onaylar"] },
      { ad: "personel", s: p, yollar: GUNLUK },
    ];
    for (const { ad, s: x, yollar } of gezi)
      for (const yol of yollar)
        for (const w of [1280, 768, 320]) {
          await x.setViewportSize({ width: w, height: 900 });
          await ac(x, yol);
          const [sw, cw] = await x.evaluate<[number, number]>("[document.documentElement.scrollWidth, document.documentElement.clientWidth]");
          denetle(sw <= cw, `${ad} ${yol} ${w} px: yatay taşma yok (${sw} / ${cw})`);
          if (EKRAN) await x.screenshot({ path: join(EKRAN, `${ad === "yönetici" ? "admin" : ad === "müdür" ? "manager" : "staff"}${yol.replace(/\W+/g, "-")}-${w}.png`), fullPage: true });
          if (w !== 1280) continue;
          const m = await metin(x, "main");
          const kalan = kalanlar(m);
          denetle(m.length > 20 && !kalan.length, `${ad} ${yol}: Türkçe sözcük ve sayı yok${kalan.length ? ` (${kalan.slice(0, 20).join(", ")})` : ""}`);
        }

    console.log("3b. Ay sonu tahmini, hedef kâr ve İçgörüler (İngilizce)");
    await y.setViewportSize({ width: 1280, height: 900 });
    for (const yol of ["/panel", "/panel/gelir-gider"]) {
      await ac(y, yol);
      const kart = await metin(y, "#ay-sonu-tahmini");
      denetle(/month-end estimate/.test(kart) && /≈/.test(kart), `${yol}: ay sonu tahmini kartı dolu`);
      denetle(!kalanlar(kart).length, `${yol}: kartta Türkçe sözcük ve sayı yok${kalanlar(kart).length ? ` (${kalanlar(kart).slice(0, 12).join(", ")})` : ""}`);
      if (EKRAN) await y.screenshot({ path: join(EKRAN, `ay-sonu${yol.replace(/\W+/g, "-")}.png`), fullPage: true });
    }
    await y.click("#ay-sonu-tahmini button:has-text('Profit target')");
    await y.waitForSelector("dialog[open] input");
    await y.fill("dialog[open] input", "abc");
    await y.click("dialog[open] button:has-text('Save')");
    const pencere = await metin(y, "dialog[open]");
    denetle(!kalanlar(pencere).length, `hedef kâr penceresi İngilizce${kalanlar(pencere).length ? ` (${kalanlar(pencere).slice(0, 12).join(", ")})` : ""}`);
    if (EKRAN) await y.screenshot({ path: join(EKRAN, "hedef-kar.png") });
    await y.fill("dialog[open] input", "1,250,000");
    await y.click("dialog[open] button:has-text('Save')");
    denetle(await bekle(y, /1,250,000/), "hedef İngilizce yazımla kaydedildi ve kartta");
    denetle(JSON.stringify(await sql`SELECT value FROM settings WHERE key = ${PROFIT_TARGET_KEY}`).includes("1250000"), "kayıttaki tutar aynı sayı");
    await ac(y, "/panel");
    denetle(/Insights/.test(await metin(y)) && /revenue (fell|rose)/.test(await metin(y)), "İçgörüler dolu ve İngilizce");

    console.log("4. Yönetici (seçimsiz)");
    await sql`UPDATE users SET locale = NULL WHERE id = ${k.asil.id}`;
    for (const [yol, ad] of [["/panel", "Genel bakış"], ["/panel/bugun", "Bugün"], ["/panel/onaylar", "Onaylar"], ["/panel/zayi", "Zayi & ikram"], ["/panel/siparisler", "Siparişler"]] as const) {
      await ac(y, yol);
      denetle((await metin(y, "main h1")).includes(ad), `${yol}: başlık "${ad}"`);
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
