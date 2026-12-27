/**
 * Ayarlar iki dilde (docs/DIL.md › Ayarlar'da kurallar), gerçek tarayıcıda; örnek kayıtlarla.
 *
 * 1. İngilizce: sayfa Tümü'de, kafede ve mağazada; sınırlı yöneticide; her düğmenin açtığı pencere ya da bölüm; asistan görüşmeleri ve
 *    mağaza yöneticisinin Yardım'ı. Kayıttaki adlar ve `lang="tr"` ile işaretli kayıt metni dışında Türkçe sözcük ve Türkçe yazılmış
 *    sayı yok; 1280, 768 ve 320 px'te yatay taşma ve kırpılan düğme yok.
 * 2. Türkçe: aynı gezinti. `E2E_ONCEKI` verilirse önceki derlemeyle satır satır aynı.
 * Düğmelere basılırken sunucuya giden yazımlar tarayıcıda durdurulur: gezinti kayıt değiştirmez, iki derleme aynı kaydı görür.
 * Girişler geçmişe yazılır: her turda önce bütün oturumlar açılır, sonra örnek kayıtlar yeniden yazılır. Düğmeler üç oturuma bölünür,
 * iki derleme yan yana gezilir; süre kısalır, basılan düğmeler aynıdır.
 *
 *   dropdb --if-exists lm_ayarlar_e2e && createdb lm_ayarlar_e2e
 *   DATABASE_URL=postgres://localhost/lm_ayarlar_e2e npx tsx scripts/predeploy.ts
 *   npx next build
 *   NODE_PATH=<playwright'ın node_modules'ü> E2E_DATABASE_URL=postgres://localhost/lm_ayarlar_e2e npx tsx scripts/dil-ayarlar-e2e.ts
 *
 * Seçenekler (ortam): E2E_PORT (3971; öncekininki bir fazlası), E2E_ONCEKI (önceki sürümün derlenmiş klasörü), E2E_KANAL (chrome: kurulu
 * Chrome), E2E_EKRAN (ekran görüntülerinin klasörü), E2E_DUGME ("6,83": yalnız bu düğmeler).
 */

import type { ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import postgres from "postgres";

import { ALL_BRANCHES, BRANCH_COOKIE } from "../src/lib/branches";
import { CLOSED_PERIODS_KEY } from "../src/lib/closed-period";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";

import { durul, girisYap, hazirla, MAGAZA, magazaHazirla, sunucuAc, sunucuKapat, tarayiciAc, type Baglam, type Sayfa } from "./dil-e2e-ortak";
import { isLocalDbUrl } from "./test-db";

const DB_URL = process.env.E2E_DATABASE_URL?.trim() ?? "";
const PORT = Number(process.env.E2E_PORT ?? 3971);
const EKRAN = process.env.E2E_EKRAN?.trim() || null;
const ONCEKI = process.env.E2E_ONCEKI?.trim() || null;
/** Yalnız bu düğmeler (1'den sayılır; düşen denemeyi yinelemek için) */
const DUGME = process.env.E2E_DUGME?.split(",").map(Number) ?? null;
const YOL = "/panel/ayarlar";
/** Düğmeli sayfanın düğmeleri bu kadar oturuma bölünür (0, 3, 6 … · 1, 4, 7 … · 2, 5, 8 …) */
const SERIT = 3;

let adim = 0;
const hatalar: string[] = [];
function denetle(kosul: unknown, metin: string): void {
  adim++;
  if (!kosul) {
    console.log(`  ✗ ${metin}`);
    hatalar.push(metin);
  }
}

/** Görünen metin ve erişilebilir adlar; pencere açıksa yalnız pencere. Kayıttaki Türkçe metin (`lang="tr"`) sayılmaz */
const OKU = `(() => {
  const kok = [...document.querySelectorAll("dialog[open], [role='dialog'], [role='alertdialog']")].at(-1) ?? document.querySelector("main") ?? document.body;
  const kayit = document.documentElement.lang === "en" ? [...kok.querySelectorAll("[lang='tr']")] : [];
  for (const e of kayit) e.style.visibility = "hidden";
  const metin = kok.innerText;
  for (const e of kayit) e.style.visibility = "";
  const nitelik = [...kok.querySelectorAll("[aria-label],[placeholder],[title],[alt]")].filter((e) => !kayit.some((k) => k.contains(e))).flatMap((e) => ["aria-label", "placeholder", "title", "alt"].map((a) => (e.getAttribute(a) ? a + "=" + e.getAttribute(a) : ""))).filter(Boolean);
  return ["ad=" + document.title, ...metin.split("\\n"), ...nitelik].map((x) => x.replace(/\\s+/g, " ").trim()).filter(Boolean);
})()`;
/** Yatay taşma, ekranın dışına çıkan ya da yazısı sığmayan düğme, bağlantı ve rozet */
const TASMA = `(() => {
  const g = document.documentElement.clientWidth, cikti = [];
  if (document.documentElement.scrollWidth > g) cikti.push("sayfa " + document.documentElement.scrollWidth + " / " + g);
  const kok = [...document.querySelectorAll("dialog[open], [role='dialog'], [role='alertdialog']")].at(-1) ?? document.body;
  for (const e of kok.querySelectorAll("button, a, label, h1, h2, h3, select, p, [data-slot='badge']")) {
    const r = e.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || getComputedStyle(e).visibility === "hidden") continue;
    const kayar = (() => { for (let u = e.parentElement; u; u = u.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(u).overflowX)) return true; return false; })();
    if (!kayar && (r.right > g + 1 || r.left < -1)) cikti.push("dışarıda: " + (e.innerText || e.tagName).slice(0, 60));
    if (/^(BUTTON|A)$/.test(e.tagName) && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline") cikti.push("sığmıyor: " + e.innerText.slice(0, 60) + " " + e.scrollWidth + " / " + e.clientWidth);
  }
  return [...new Set(cikti)];
})()`;
const PENCERE = `document.querySelectorAll("dialog[open], [role='dialog'], [role='alertdialog']").length`;
const DUGMELER = `[...document.querySelectorAll("main button")].filter((e) => !e.disabled && e.offsetParent)`;
/** Telefonda kapalı bölümler ve ayrıntılar açılır: yazının tamamı okunur */
const HEPSINI_AC = `(() => {
  document.querySelectorAll("main details").forEach((d) => { d.open = true; });
  document.querySelectorAll("main section button[aria-expanded='false']").forEach((b) => { if (b.offsetParent && !b.getAttribute("aria-haspopup")) b.click(); });
})()`;

interface Yonlendirme {
  route(kalip: string, f: (r: { request(): { method(): string }; abort(): Promise<void>; continue(): Promise<void> }) => Promise<void>): Promise<void>;
}
type Gorulen = Map<string, string[]>;
type Bak = (ad: string, satirlar: string[], sayfa: Sayfa) => Promise<void>;
interface Gezi {
  ad: string;
  eposta: string;
  kapsam: string;
  yol: string;
  /** Her düğmesine basılır */
  dugmeler?: boolean;
}

async function oturumAc(b: Baglam, base: string, dil: "tr" | "en", g: Gezi, parola: string): Promise<Sayfa> {
  await b.addCookies([{ name: BRANCH_COOKIE, value: g.kapsam, url: base }]);
  const s = await b.newPage();
  s.on("pageerror", (e: Error) => denetle(false, `${dil} ${g.ad} sayfa hatası: ${e.message}`));
  await s.goto(`${base}/giris`, { waitUntil: "networkidle" });
  await girisYap(s, g.eposta, parola);
  return s;
}

/** `serit`: düğmelerden bu oturuma düşenler; sayfanın kendisini ilk oturum okur */
async function gez(b: Baglam, s: Sayfa, base: string, dil: "tr" | "en", g: Gezi, serit: number, bak: Bak, gorulen: Gorulen): Promise<void> {
  let durdur = false;
  await (b as unknown as Yonlendirme).route("**/*", async (r) => (durdur && r.request().method() === "POST" ? r.abort() : r.continue()));
  const oku = async (ad: string) => {
    const satirlar = await s.evaluate<string[]>(OKU);
    gorulen.set(ad, satirlar);
    await bak(ad, satirlar, s);
  };
  const ac = async (genislik: number) => {
    await s.setViewportSize({ width: genislik, height: 900 });
    await s.goto(`${base}${g.yol}`, { waitUntil: "networkidle" });
    await durul(s);
    await s.evaluate(HEPSINI_AC);
    await new Promise((r) => setTimeout(r, 250));
  };
  await ac(1280);
  denetle((await s.evaluate<string>("document.documentElement.lang")) === dil, `${dil} ${g.ad}: html[lang]`);
  const once = new Set(await s.evaluate<string[]>(OKU));
  if (serit === 0) await oku(g.ad);
  if (!g.dugmeler) return;
  if (serit === 0) await ac(1280);
  const adlar = await s.evaluate<string[]>(`${DUGMELER}.map((e) => (e.innerText || e.getAttribute("aria-label") || "").trim())`);
  durdur = true;
  for (let i = serit; i < adlar.length; i += SERIT) {
    if (DUGME && !DUGME.includes(i + 1)) continue;
    await ac(1280);
    await s.evaluate(`${DUGMELER}[${i}]?.click()`);
    await new Promise((r) => setTimeout(r, 450));
    // Etki hesabı yoğun makinede sonra gelir: yarım ekran okunmaz
    await durul(s);
    const pencere = await s.evaluate<number>(PENCERE);
    const satirlar = await s.evaluate<string[]>(OKU);
    if (pencere || satirlar.some((x) => !once.has(x))) await oku(`${g.ad} › ${i + 1}. düğme`);
  }
  durdur = false;
}

/** Örnek kayıtlar: kapanmış ay, açık ve kapanmış hatalar, günlük işler, geçmiş, ay bazlı değişiklik, görüşme, adı değiştirilmiş kategoriler */
async function kayitlar(sql: postgres.Sql, kisi: { id: number; ad: string }): Promise<void> {
  await sql`DELETE FROM error_log`;
  for (let i = 1; i <= 12; i++) {
    await sql`INSERT INTO error_log (fingerprint, source, level, name, message, path, detail, digest, stack, count, first_seen, last_seen, resolved_at)
              VALUES (${`e2e${i}`.padStart(64, "0")}, ${i % 3 ? "server" : "client"}, 'error', 'Error', ${`Sample failure ${i}`}, '/panel/urunler', 'Sample detail', ${`dig${i}`}, 'Error: sample', ${i * 700},
                      now() - interval '9 days', now() - ${`${i} hours`}::interval, ${i > 10 ? sql`now() - interval '1 day'` : null})`;
  }
  await sql`DELETE FROM job_runs`;
  await sql`INSERT INTO job_runs (job, status, started_at, finished_at, steps, message) VALUES
    ('gunluk', 'error', now() - interval '30 hours', now() - interval '30 hours' + interval '9 seconds', ${sql.json({})}, 'Sample failure'),
    ('gunluk', 'ok', now() - interval '5 hours', now() - interval '5 hours' + interval '14 seconds', ${sql.json({})}, NULL),
    ('parasut', 'running', now() - interval '3 hours', NULL, ${sql.json({})}, NULL)`;
  await sql`DELETE FROM activity_log`;
  await sql`INSERT INTO activity_log (at, user_name, action, detail, user_id, via, branch_id) VALUES
    (now() - interval '10 minutes', ${kisi.ad}, 'Ayarlar kaydedildi', 'KDV %10 → %20', ${kisi.id}, NULL, NULL),
    (now() - interval '20 minutes', ${kisi.ad}, 'Fatura ödendi', 'Example Foods', ${kisi.id}, 'asistan', 'tuzla'),
    (now() - interval '2 days', 'Sistem', 'Hatırlatıcı gönderildi', 'Kira', NULL, NULL, NULL),
    (now() - interval '3 days', 'Former Person', 'Kullanıcı silindi', 'Someone', NULL, NULL, ${MAGAZA})`;
  await sql`DELETE FROM setting_versions`;
  await sql`INSERT INTO setting_versions (key, branch_id, from_month, value, note, created_by) VALUES ('kdv', '', '2026-10', 0.2, 'Sample note', ${kisi.ad}), ('fire', 'tuzla', '2026-11', 0.07, NULL, ${kisi.ad})`;
  await sql`DELETE FROM asistan_gorusmeleri`;
  await sql`INSERT INTO asistan_gorusmeleri (conversation_id, user_id, user_name, rol, kanal, baslangic, sure_sn, arac_sayisi, arac_adlari, kredi, usd, durum, hata, dokum) VALUES
    ('e2e-1', ${kisi.id}, ${kisi.ad}, 'admin', 'sesli', now() - interval '2 hours', 132, 2, ${sql.json(["ciro"])}, 1250, 0.25, 'done', NULL, ${sql.json([{ rol: "user", metin: "Sample question" }])}),
    ('e2e-2', ${kisi.id}, ${kisi.ad}, 'admin', 'yazili', now() - interval '3 hours', 12, 0, ${sql.json([])}, 10, 0.01, 'failed', 'sample', ${sql.json([])})`;
  await sql`DELETE FROM invoices WHERE supplier LIKE 'E2E %'`;
  await sql`INSERT INTO invoices (date, supplier, invoice_no, category, amount, payable, source, branch_id) SELECT '2026-10-07', 'E2E Foods', 'X-1', key, 11000, 12000, 'manual', NULL FROM invoice_categories ORDER BY sort_order LIMIT 1`;
  // Ekim kapalı: yukarıdaki fatura ve aşağıdaki harcama kapanıştan sonra girildi, karar bekler
  const kapanis = { months: { "2026-10": { at: "2026-11-02T09:00:00.000Z", by: kisi.ad, check: { invoices: 3, invoiceTotal: 45_250.5, expenses: 2, expenseTotal: 1800, yuvarlama: 2 } } } };
  await sql`INSERT INTO integration_state (key, value) VALUES (${CLOSED_PERIODS_KEY}, ${sql.json(kapanis)}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
  const [harcama] = await sql<{ id: number }[]>`SELECT id FROM expense_categories ORDER BY id LIMIT 1`;
  await sql`DELETE FROM expense_entries WHERE description = 'E2E repair'`;
  if (harcama) await sql`INSERT INTO expense_entries (date, category_id, amount, description, branch_id) VALUES ('2026-10-09', ${harcama.id}, 1240.5, 'E2E repair', NULL)`;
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
  await magazaHazirla(sql, parola);

  const GEZILER: Gezi[] = [
    { ad: "Tümü", eposta: k.asil.eposta, kapsam: ALL_BRANCHES, yol: YOL, dugmeler: true },
    { ad: "kafe", eposta: k.asil.eposta, kapsam: "tuzla", yol: YOL },
    { ad: "mağaza", eposta: k.asil.eposta, kapsam: MAGAZA, yol: YOL, dugmeler: true },
    { ad: "görüşmeler", eposta: k.asil.eposta, kapsam: ALL_BRANCHES, yol: `${YOL}/asistan-gorusmeleri` },
    { ad: "mağazada Yardım", eposta: k.asil.eposta, kapsam: MAGAZA, yol: "/panel/yardim" },
  ];

  const adlar = await sql<{ ad: string }[]>`SELECT name AS ad FROM branches UNION SELECT id FROM branches UNION SELECT name FROM users UNION SELECT name FROM invoice_categories UNION SELECT name FROM ingredient_categories
    UNION SELECT supplier FROM invoices UNION SELECT name FROM suppliers UNION SELECT name FROM count_groups UNION SELECT name FROM categories UNION SELECT name FROM expense_categories UNION SELECT name FROM sale_items UNION SELECT name FROM products`;
  const yazilar = [...new Set(adlar.map((x) => x.ad.trim()))].filter((x) => x.length > 2).sort((x, y) => y.length - x.length);
  const kalanlar = (ham: string) => {
    let m = ham.replace(/[\w.-]+@[\w.-]+/g, " ").replace(/^\p{Lu}{1,2}$/u, "").replace("Notifications alt+T", "").replace(/docs\/[A-Z-]+\.md/g, "");
    for (const y of yazilar) m = m.split(y).join(" ");
    return [...turkceKalanlar(m, TURKCE_ASCII), ...(m.match(/(?<![\d.,])(?!0)\d{1,3}(?:\.\d{3})+(?![\d.])|(?<![\d.,])\d+,\d{1,2}(?!\d)/g) ?? [])];
  };

  const tarayici = await tarayiciAc();
  const sunucular: ChildProcess[] = [];
  const gizli = randomBytes(32).toString("hex");
  try {
    sunucular.push(await sunucuAc(process.cwd(), PORT, DB_URL, gizli));
    /** Verilen derlemeler aynı dilde yan yana gezilir: önce bütün oturumlar açılır, sonra kayıtlar yazılır */
    const gezinti = async (dil: "tr" | "en", turlar: { port: number; bak: Bak }[]): Promise<Gorulen[]> => {
      await sql`UPDATE users SET locale = ${dil} WHERE id = ${k.asil.id}`;
      const oturumlar: { n: number; g: Gezi; serit: number; b: Baglam; base: string; s: Sayfa }[] = [];
      for (const [n, { port }] of turlar.entries())
        for (const g of GEZILER)
          for (let serit = 0; serit < (g.dugmeler ? SERIT : 1); serit++) {
            const b = await tarayici.newContext({ viewport: { width: 1280, height: 900 }, locale: "tr-TR" });
            const base = `http://localhost:${port}`;
            oturumlar.push({ n, g, serit, b, base, s: await oturumAc(b, base, dil, g, parola) });
          }
      await kayitlar(sql, k.asil);
      const gorulen = turlar.map((): Gorulen => new Map());
      await Promise.all(
        turlar.flatMap((_, n) =>
          Array.from({ length: SERIT }, async (_x, serit) => {
            for (const o of oturumlar.filter((x) => x.n === n && x.serit === serit)) {
              await gez(o.b, o.s, o.base, dil, o.g, serit, turlar[n].bak, gorulen[n]);
              await o.b.close();
            }
          }),
        ),
      );
      return gorulen;
    };
    const taskinlar = new Set<string>();
    const sigar = async (dil: string, ad: string, s: Sayfa) => {
      for (const w of [1280, 768, 320]) {
        await s.setViewportSize({ width: w, height: 900 });
        await new Promise((r) => setTimeout(r, 150));
        if (w === 320 && !ad.includes(" › ")) await s.evaluate(HEPSINI_AC);
        await new Promise((r) => setTimeout(r, 150));
        const t = (await s.evaluate<string[]>(TASMA)).filter((x) => !taskinlar.has(`${dil} ${w} ${x}`));
        for (const x of t) taskinlar.add(`${dil} ${w} ${x}`);
        denetle(!t.length, `${dil} ${ad} ${w} px: ${t.join("; ")}`);
        if (EKRAN && w !== 768) await s.screenshot({ path: join(EKRAN, `${dil}-${ad.replace(/[^\p{L}\d]+/gu, "-")}-${w}.png`), fullPage: !ad.includes(" › ") });
      }
    };

    console.log("1. İngilizce");
    // Her düğmede sayfanın geri kalanı da okunur: aynı satır bir kez söylenir
    const bakilan = new Set<string>();
    const [en] = await gezinti("en", [{ port: PORT, bak: async (ad, satirlar, s) => {
      for (const satir of satirlar) {
        if (bakilan.has(satir)) continue;
        bakilan.add(satir);
        const kalan = kalanlar(satir);
        denetle(!kalan.length, `en ${ad}: "${satir.slice(0, 140)}" (${kalan.join(", ")})`);
      }
      await sigar("en", ad, s);
    } }]);
    console.log(`  ${en.size} ekran`);

    console.log("2. Türkçe");
    if (ONCEKI) sunucular.push(await sunucuAc(ONCEKI, PORT + 1, DB_URL, gizli));
    const [tr, eski] = await gezinti("tr", [{ port: PORT, bak: (ad, _satirlar, s) => sigar("tr", ad, s) }, ...(ONCEKI ? [{ port: PORT + 1, bak: async () => {} }] : [])]);
    console.log(`  ${tr.size} ekran`);
    denetle(tr.size === en.size, `iki dilde aynı sayıda ekran (${tr.size} / ${en.size}): ${[...tr.keys()].filter((x) => !en.has(x)).concat([...en.keys()].filter((x) => !tr.has(x))).join(", ")}`);

    if (eski) {
      console.log("3. Türkçesi önceki sürümle aynı");
      denetle(eski.size === tr.size, `iki sürümde aynı sayıda ekran (${tr.size} / ${eski.size}): ${[...eski.keys()].filter((x) => !tr.has(x)).join(", ")}`);
      const sade = (x: string) => x.replace(/\d+\.\d+\.\d+(?: \([\da-f]+\))?/g, "<sürüm>").replace(/localhost:\d+/g, "localhost").replace(/\b\d{1,2}[:.]\d{2}(?:[:.]\d{2})?\b/g, "<saat>").replace(/\b\d+ (sn|dk|saniye|dakika) önce\b/g, "<süre>").replace(/[\d.,]+ (MB|KB)/g, "<boy>");
      for (const [ad, satirlar] of tr) {
        const [y, e] = [satirlar.map(sade), (eski.get(ad) ?? ["(ekran yok)"]).map(sade)];
        const fark = [...e.filter((x) => !y.includes(x)).map((x) => `- ${x}`), ...y.filter((x) => !e.includes(x)).map((x) => `+ ${x}`)];
        denetle(!fark.length, `tr ${ad} önceki sürümden farklı:\n      ${fark.slice(0, 10).join("\n      ")}`);
      }
    }
  } finally {
    await tarayici.close();
    for (const p of sunucular) await sunucuKapat(p);
    await sql.end();
  }
  console.log(`\n${adim} denetim, ${hatalar.length} hata`);
  if (hatalar.length) process.exit(1);
  console.log("Hepsi geçti.");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
