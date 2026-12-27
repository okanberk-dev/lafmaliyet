/**
 * Yönetim konsolu iki dilde (docs/DIL.md › Yönetim konsolunda kurallar), gerçek tarayıcıda; örnek şubelerle.
 *
 * 1. İngilizce: her sayfa, sayfadaki her düğmenin açtığı pencere ve her sihirbazın gidilebilen adımları. Kayıttaki adlar dışında Türkçe
 *    sözcük ve Türkçe yazılmış sayı yok; 1280, 768 ve 320 px'te yatay taşma ve kırpılan düğme yok.
 * 2. Türkçe: aynı gezinti. `E2E_ONCEKI` verilirse önceki derlemeyle satır satır aynı.
 * Konsol kendi adresinden açılır (yonetim.localhost): kişinin dili orada konsol oturumundan okunur.
 * Düğmelere basılırken sunucuya giden yazımlar tarayıcıda durdurulur: gezinti kayıt değiştirmez, iki derleme aynı kaydı görür.
 *
 *   dropdb --if-exists lm_konsol_e2e && createdb lm_konsol_e2e
 *   DATABASE_URL=postgres://localhost/lm_konsol_e2e npx tsx scripts/predeploy.ts
 *   npx next build
 *   NODE_PATH=<playwright'ın node_modules'ü> E2E_DATABASE_URL=postgres://localhost/lm_konsol_e2e npx tsx scripts/dil-konsol-e2e.ts
 *
 * Seçenekler (ortam): E2E_PORT (3961; öncekininki bir fazlası), E2E_ONCEKI (önceki sürümün derlenmiş klasörü), E2E_KANAL (chrome: kurulu
 * Chrome), E2E_EKRAN (ekran görüntülerinin klasörü).
 */

import type { ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import postgres from "postgres";

import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import {
  KONSOL_ASILPOS_GECIS_YOLU, KONSOL_KASA_GUNCELLE_YOLU, KONSOL_KASA_TASI_YOLU, KONSOL_LISANS_YOLU, KONSOL_SUBE_KAPAT_YOLU, KONSOL_SUBELER_YOLU, KONSOL_YENI_SUBE_YOLU,
  KONSOL_YONETICI_EKLE_YOLU, KONSOL_YONETICILER_YOLU, konsolSubeYolu, YONETIM_GIRIS, YONETIM_YOLU,
} from "../src/lib/yonetim-host";

import { durul, girisYap, hazirla, MAGAZA, magazaHazirla, sunucuAc, sunucuKapat, tarayiciAc, type Baglam, type Sayfa } from "./dil-e2e-ortak";
import { isLocalDbUrl } from "./test-db";

const DB_URL = process.env.E2E_DATABASE_URL?.trim() ?? "";
const PORT = Number(process.env.E2E_PORT ?? 3961);
const EKRAN = process.env.E2E_EKRAN?.trim() || null;
const ONCEKI = process.env.E2E_ONCEKI?.trim() || null;

const KAPALI = "e2e-konsol-kapali";
const SILINEN = "e2e-konsol-silinen";
const SAYFALAR = [YONETIM_YOLU, KONSOL_SUBELER_YOLU, konsolSubeYolu("tuzla"), konsolSubeYolu(MAGAZA), konsolSubeYolu(KAPALI), KONSOL_YONETICILER_YOLU, KONSOL_LISANS_YOLU];
/** Sihirbazın en az bu kadar adımı görülmeli: gezinti ilk adımda takılırsa deneme boşuna geçmesin */
const SIHIRBAZLAR: Record<string, number> = {
  [KONSOL_YENI_SUBE_YOLU]: 5,
  [KONSOL_KASA_TASI_YOLU]: 3,
  [KONSOL_YONETICI_EKLE_YOLU]: 3,
  [KONSOL_SUBE_KAPAT_YOLU]: 3,
  [KONSOL_KASA_GUNCELLE_YOLU]: 1,
  [KONSOL_ASILPOS_GECIS_YOLU]: 2,
};

let adim = 0;
const hatalar: string[] = [];
function denetle(kosul: unknown, metin: string): void {
  adim++;
  if (!kosul) {
    console.log(`  ✗ ${metin}`);
    hatalar.push(metin);
  }
}

/** Görünen metin ve erişilebilir adlar; pencere açıksa yalnız pencere */
const OKU = `(() => {
  const kok = [...document.querySelectorAll("dialog[open], [role='dialog'], [role='alertdialog']")].at(-1) ?? document.querySelector("main") ?? document.body;
  const nitelik = [...kok.querySelectorAll("[aria-label],[placeholder],[title],[alt]")].flatMap((e) => ["aria-label", "placeholder", "title", "alt"].map((a) => (e.getAttribute(a) ? a + "=" + e.getAttribute(a) : ""))).filter(Boolean);
  return ["ad=" + document.title, ...kok.innerText.split("\\n"), ...nitelik].map((x) => x.replace(/\\s+/g, " ").trim()).filter(Boolean);
})()`;
/** Yatay taşma, ekranın dışına çıkan ya da yazısı sığmayan düğme, bağlantı ve rozet */
const TASMA = `(() => {
  const g = document.documentElement.clientWidth, cikti = [];
  if (document.documentElement.scrollWidth > g) cikti.push("sayfa " + document.documentElement.scrollWidth + " / " + g);
  const kok = [...document.querySelectorAll("dialog[open], [role='dialog'], [role='alertdialog']")].at(-1) ?? document.body;
  for (const e of kok.querySelectorAll("button, a, label, h1, h2, h3, select, [data-slot='badge']")) {
    const r = e.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || getComputedStyle(e).visibility === "hidden") continue;
    const kayar = (() => { for (let u = e.parentElement; u; u = u.parentElement) if (/auto|scroll/.test(getComputedStyle(u).overflowX)) return true; return false; })();
    if (!kayar && (r.right > g + 1 || r.left < -1)) cikti.push("dışarıda: " + (e.innerText || e.tagName).slice(0, 60));
    if (/^(BUTTON|A)$/.test(e.tagName) && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline") cikti.push("sığmıyor: " + e.innerText.slice(0, 60) + " " + e.scrollWidth + " / " + e.clientWidth);
  }
  return [...new Set(cikti)];
})()`;
const PENCERE = `document.querySelectorAll("dialog[open], [role='dialog'], [role='alertdialog']").length`;
const DUGMELER = `[...document.querySelectorAll("main button")].filter((e) => !e.disabled && e.getAttribute("type") !== "submit" && e.offsetParent)`;
/** Adımı doldurur: seçim, kutu ve onay; sonra ileri düğmesinin durumu */
const DOLDUR = `(() => {
  const yaz = (e, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, v); e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); };
  const adlar = new Set();
  for (const g of document.querySelectorAll("main [role=radiogroup]")) if (!g.querySelector("[aria-checked=true], input:checked")) g.querySelector("[role=radio]:not([aria-disabled=true])")?.click();
  for (const e of document.querySelectorAll("main input")) {
    if (e.disabled || e.getAttribute("aria-disabled") === "true" || !e.offsetParent && e.type !== "radio" && e.type !== "checkbox") continue;
    if (e.type === "radio") { if (!adlar.has(e.name)) { adlar.add(e.name); if (![...document.getElementsByName(e.name)].some((x) => x.checked)) e.click(); } }
    else if (e.type === "checkbox") { if (!e.checked && document.querySelectorAll("main input[type=checkbox]").length < 4) e.click(); }
    else if (!e.value) yaz(e, e.type === "email" ? "demo@ornek.test" : e.type === "password" || e.inputMode === "numeric" ? "482163" : e.type === "date" ? "2027-01-04" : e.type === "tel" ? "+254700000000" : /kimlik|-id$/.test(e.id) ? "demo-branch" : "Demo");
  }
})()`;

interface Yonlendirme {
  route(kalip: string, f: (r: { request(): { method(): string }; abort(): Promise<void>; continue(): Promise<void> }) => Promise<void>): Promise<void>;
}

type Gorulen = Map<string, string[]>;

async function gez(tarayiciBaglami: Baglam, base: string, dil: "tr" | "en", eposta: string, parola: string, bak: (ad: string, satirlar: string[], sayfa: Sayfa) => Promise<void>): Promise<Gorulen> {
  const s = await tarayiciBaglami.newPage();
  const gorulen: Gorulen = new Map();
  s.on("pageerror", (e: Error) => denetle(false, `${dil} sayfa hatası: ${e.message}`));
  await s.goto(`${base}${YONETIM_GIRIS}`, { waitUntil: "networkidle" });
  await girisYap(s, eposta, parola);
  let durdur = false;
  await (tarayiciBaglami as unknown as Yonlendirme).route("**/*", async (r) => (durdur && r.request().method() === "POST" ? r.abort() : r.continue()));
  const oku = async (ad: string) => {
    const satirlar = await s.evaluate<string[]>(OKU);
    gorulen.set(ad, satirlar);
    await bak(ad, satirlar, s);
  };
  const ac = async (yol: string, genislik = 1280) => {
    await s.setViewportSize({ width: genislik, height: 900 });
    await s.goto(`${base}${yol}`, { waitUntil: "networkidle" });
    await durul(s);
    await s.evaluate("document.querySelectorAll('main details').forEach((d) => { d.open = true; })");
  };
  for (const yol of SAYFALAR) {
    await ac(yol);
    denetle((await s.evaluate<string>("document.documentElement.lang")) === dil, `${dil} ${yol}: html[lang]`);
    await oku(yol);
    // Her düğmenin açtığı pencere; yazımlar yolda durur
    const adlar = await s.evaluate<string[]>(`${DUGMELER}.map((e) => (e.innerText || e.getAttribute("aria-label") || "").trim())`);
    durdur = true;
    for (let i = 0; i < adlar.length; i++) {
      await ac(yol, 320);
      await s.evaluate(`${DUGMELER}[${i}]?.click()`);
      await new Promise((r) => setTimeout(r, 350));
      if (await s.evaluate<number>(PENCERE)) await oku(`${yol} › ${i + 1}. düğme`);
    }
    durdur = false;
  }
  for (const yol of Object.keys(SIHIRBAZLAR)) {
    await ac(yol, 320);
    let onceki = "";
    let n = 0;
    for (; n < 10; n++) {
      const baslik = (await s.evaluate<string[]>(OKU)).join("\n");
      if (baslik === onceki) break;
      await oku(`${yol} › ${n + 1}. adım`);
      await s.evaluate(DOLDUR);
      await new Promise((r) => setTimeout(r, 250));
      await oku(`${yol} › ${n + 1}. adım, dolu`);
      onceki = (await s.evaluate<string[]>(OKU)).join("\n");
      if (!(await s.evaluate<boolean>(`(() => { const b = document.querySelector("main button[type=submit][value=next]"); if (!b || b.disabled) return false; b.click(); return true; })()`))) {
        n++;
        break;
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    denetle(n >= SIHIRBAZLAR[yol], `${dil} ${yol}: ${n} adım görüldü (en az ${SIHIRBAZLAR[yol]})`);
  }
  return gorulen;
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
  await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order) VALUES (${KAPALI}, 'Closed E2E', 'fiziksel', 'asilpos', false, 50) ON CONFLICT (id) DO UPDATE SET active = false, deleted_at = NULL`;
  await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order, deleted_at) VALUES (${SILINEN}, 'Deleted E2E', 'fiziksel', 'asilpos', false, 51, now() - interval '3 days') ON CONFLICT (id) DO UPDATE SET active = false, deleted_at = now() - interval '3 days'`;
  await sql`INSERT INTO users (name, email, role, password_hash) VALUES ('Second Admin E2E', 'admin-two@ornek.test', 'admin', 'x') ON CONFLICT (email) DO UPDATE SET role = 'admin', active = true`;

  const adlar = await sql<{ ad: string }[]>`SELECT name AS ad FROM branches UNION SELECT id FROM branches UNION SELECT name FROM users`;
  const yazilar = [...new Set(adlar.map((x) => x.ad.trim()))].filter((x) => x.length > 2).sort((x, y) => y.length - x.length);
  const kalanlar = (ham: string) => {
    // Adres, baş harfler ve bildirim çubuğunun kısayolu söz değil
    let m = ham.replace(/[\w.-]+@[\w.-]+/g, " ").replace(/^\p{Lu}{1,2}$/u, "").replace("Notifications alt+T", "");
    for (const y of yazilar) m = m.split(y).join(" ");
    return [...turkceKalanlar(m, TURKCE_ASCII), ...(m.match(/(?<![\d.,])(?!0)\d{1,3}(?:\.\d{3})+(?![\d.])|(?<![\d.,])\d+,\d{1,2}(?!\d)/g) ?? [])];
  };

  const tarayici = await tarayiciAc();
  const sunucular: ChildProcess[] = [];
  const gizli = randomBytes(32).toString("hex");
  try {
    sunucular.push(await sunucuAc(process.cwd(), PORT, DB_URL, gizli));
    const gezinti = async (port: number, dil: "tr" | "en", bak: (ad: string, satirlar: string[], sayfa: Sayfa) => Promise<void>) => {
      await sql`UPDATE users SET locale = ${dil} WHERE id = ${k.asil.id}`;
      const b = await tarayici.newContext({ viewport: { width: 1280, height: 900 }, locale: "tr-TR" });
      const g = await gez(b, `http://yonetim.localhost:${port}`, dil, k.asil.eposta, parola, bak);
      await b.close();
      return g;
    };
    const sigar = async (dil: string, ad: string, s: Sayfa) => {
      const adimda = ad.includes(" › ");
      for (const w of adimda ? [320] : [320, 768, 1280]) {
        await s.setViewportSize({ width: w, height: 900 });
        await new Promise((r) => setTimeout(r, 120));
        const t = await s.evaluate<string[]>(TASMA);
        denetle(!t.length, `${dil} ${ad} ${w} px: ${t.join("; ")}`);
        if (EKRAN && w !== 768) await s.screenshot({ path: join(EKRAN, `${dil}${ad.replace(/[^\p{L}\d]+/gu, "-")}-${w}.png`), fullPage: !adimda || ad.includes("adım") });
      }
    };

    console.log("1. İngilizce");
    const en = await gezinti(PORT, "en", async (ad, satirlar, s) => {
      for (const satir of satirlar) {
        const kalan = kalanlar(satir);
        denetle(!kalan.length, `en ${ad}: "${satir.slice(0, 140)}" (${kalan.join(", ")})`);
      }
      await sigar("en", ad, s);
    });
    console.log(`  ${en.size} ekran`);

    console.log("2. Türkçe");
    const tr = await gezinti(PORT, "tr", (ad, _satirlar, s) => sigar("tr", ad, s));
    console.log(`  ${tr.size} ekran`);
    denetle(tr.size === en.size, `iki dilde aynı sayıda ekran (${tr.size} / ${en.size}): ${[...tr.keys()].filter((x) => !en.has(x)).concat([...en.keys()].filter((x) => !tr.has(x))).join(", ")}`);

    if (ONCEKI) {
      console.log("3. Türkçesi önceki sürümle aynı");
      sunucular.push(await sunucuAc(ONCEKI, PORT + 1, DB_URL, gizli));
      const eski = await gezinti(PORT + 1, "tr", async () => {});
      const sade = (x: string) => x.replace(/\d+\.\d+\.\d+(?: \([\da-f]+\))?/g, "<sürüm>").replace(/localhost:\d+/g, "localhost").replace(/\b\d{1,2}[:.]\d{2}(?:[:.]\d{2})?\b/g, "<saat>").replace(/\b\d+ (sn|dk|saniye|dakika) önce\b|az önce/g, "<süre>");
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
