/**
 * Dil seçmemiş kişide ekranların aynılığı (docs/DIL.md › Testler): panelin iki derlemesi (önceki sürüm ve bu dal) aynı
 * veritabanıyla yan yana açılır; yönetici, müdür ve personel menüdeki her yolu ikisinde arka arkaya ziyaret eder. Sayfanın
 * adı, `html[lang]`, görünen metni ve erişilebilir adları (aria-label, placeholder, title, alt) satır satır aynı olmalı.
 * Bilerek eklenenler (dil kartı, giriş düğmeleri) `EKLENEN`'de yazılı: yalnız o sayfada ve yalnız eklenen satır olarak sayılır.
 *
 *   dropdb --if-exists lm_dil_e2e && createdb lm_dil_e2e
 *   DATABASE_URL=postgres://localhost/lm_dil_e2e npx tsx scripts/predeploy.ts        # bu dalın göçleri
 *   (iki klasörde de) npx next build
 *   NODE_PATH=<playwright'ın node_modules'ü> E2E_DATABASE_URL=postgres://localhost/lm_dil_e2e \
 *     E2E_ONCEKI=<önceki sürümün klasörü> npx tsx scripts/dil-aynilik-e2e.ts
 *
 * Seçenekler: E2E_PORT (3953; öncekininki bir fazlası), E2E_KANAL (chrome), E2E_YOLLAR (virgülle; verilmezse menünün yolları),
 * E2E_SUBELER (virgülle; yönetici aynı yolları bu şubeler seçiliyken de gezer: örnek kasa ve sayım kayıtlarıyla
 * `E2E_SUBELER=tuzla,marina E2E_YOLLAR=/panel/kasa?gun=…`).
 */

import type { ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";

import postgres from "postgres";

import { MAGAZA_PALETI, NAV_FOOTER, NAV_GROUPS } from "../src/components/panel/nav";
import { BRANCH_COOKIE } from "../src/lib/branches";

import { durul, girisYap, hazirla, MAGAZA, sunucuAc, sunucuKapat, tarayiciAc, type KisiAdi, type Sayfa } from "./dil-e2e-ortak";
import { isLocalDbUrl } from "./test-db";

const DB_URL = process.env.E2E_DATABASE_URL?.trim() ?? "";
const PORT = Number(process.env.E2E_PORT ?? 3953);
const ONCEKI = process.env.E2E_ONCEKI?.trim();

/** Konsolun kişi menüsündeki dil düğmeleri */
const KONSOL_DILI = ["TR", "EN", "aria-label=Dil", "aria-label=Türkçe", "aria-label=English"];
/** Sayfaya bilerek eklenen satırlar */
const EKLENEN: Record<string, readonly string[]> = {
  "/giris": ["TR", "EN", "aria-label=Bu sayfanın dili", "aria-label=Türkçe", "aria-label=English"],
  "/yonetim/giris": ["TR", "EN", "aria-label=Bu sayfanın dili", "aria-label=Türkçe", "aria-label=English"],
  "/yonetim": KONSOL_DILI,
  "/yonetim/subeler": KONSOL_DILI,
  "/yonetim/yoneticiler": KONSOL_DILI,
  "/panel/hesap": [
    "Dil", "Türkçe", "English", "Varsayılan (şubeye göre)", "aria-label=Dil",
    "Panelin sizin gördüğünüz dili; başka kimsenin ekranı değişmez.",
    "Varsayılan şu an: Türkçe. Mağaza ekranları seçili şubenin dilinde açılır.",
    "Bazı ekranlar henüz Türkçe.",
  ],
};

const OKU = `(() => {
  const nitelik = [];
  for (const e of document.querySelectorAll("[aria-label],[placeholder],[title],[alt]"))
    for (const a of ["aria-label", "placeholder", "title", "alt"]) { const v = e.getAttribute(a); if (v) nitelik.push(a + "=" + v); }
  return ["html[lang]=" + document.documentElement.lang, "ad=" + document.title, "yol=" + location.pathname + location.search,
    ...document.body.innerText.split("\\n").map((x) => x.replace(/\\s+/g, " ").trim()).filter(Boolean), ...nitelik];
})()`;
/** İki yanda kendiliğinden ayrı olan: saat, süre, sunucunun portu, sürüm */
const sade = (satir: string) => satir.replace(/^(Asil yönetim paneli) \d+\.\d+\.\d+.*$/, "$1 <sürüm>").replace(/localhost:\d+/g, "localhost").replace(/\b\d{1,2}[:.]\d{2}(?:[:.]\d{2})?\b/g, "<saat>").replace(/\b\d+ (sn|dk|saniye|dakika) önce\b/g, "<süre>").replace(/az önce/g, "<süre>");

async function oku(s: Sayfa, port: number, yol: string): Promise<string[]> {
  await s.goto(`http://localhost:${port}${yol}`, { waitUntil: "networkidle" }).catch(() => {});
  await durul(s);
  return (await s.evaluate<string[]>(OKU)).map(sade);
}

/** Fark: öncekinde olup yenide olmayan (−) ve yenide fazladan olan (+), yinelenen satırlar sayılarak; sıra da aynı olmalı */
function fark(once: string[], sonra: string[], eklenen: readonly string[]): string[] {
  const kalan = [...eklenen];
  const cikti: string[] = [];
  let i = 0;
  for (const x of sonra) {
    if (x === once[i]) {
      i++;
      continue;
    }
    const e = kalan.indexOf(x);
    if (e >= 0) kalan.splice(e, 1);
    else if (once.indexOf(x, i) >= 0) {
      const j = once.indexOf(x, i);
      cikti.push(...once.slice(i, j).map((y) => `- ${y}`));
      i = j + 1;
    } else cikti.push(`+ ${x}`);
  }
  return [...cikti, ...once.slice(i).map((y) => `- ${y}`)];
}

async function main() {
  if (!isLocalDbUrl(DB_URL)) {
    console.error("E2E_DATABASE_URL bu bilgisayardaki, göçleri uygulanmış bir Postgres olmalı: deneme şube ve kişi yazar.");
    process.exit(2);
  }
  if (!ONCEKI) {
    console.error("E2E_ONCEKI: önceki sürümün derlenmiş klasörü verilmedi.");
    process.exit(2);
  }
  const sql = postgres(DB_URL, { max: 1, onnotice: () => {} });
  const parola = randomBytes(18).toString("base64url");
  const k = await hazirla(sql, parola);
  const secret = randomBytes(32).toString("hex");
  const sunucular: ChildProcess[] = [];
  const tarayici = await tarayiciAc();
  let sayfa = 0;
  const farkli: string[] = [];
  try {
    sunucular.push(await sunucuAc(process.cwd(), PORT, DB_URL, secret), await sunucuAc(ONCEKI, PORT + 1, DB_URL, secret));
    const karsilastir = async (ad: string, yeni: Sayfa, eski: Sayfa, yol: string) => {
      // Sayfa açılınca yazan (okundu, son görülme) işler iki yanı farklılaştırmasın: fark varsa ikisi bir kez daha okunur
      let f: string[] = [];
      for (let deneme = 0; deneme < 2; deneme++) {
        const once = await oku(eski, PORT + 1, yol);
        const sonra = await oku(yeni, PORT, yol);
        f = fark(once, sonra, EKLENEN[yol] ?? []);
        if (!f.length) break;
      }
      sayfa++;
      console.log(`  ${f.length ? "✗" : "✓"} ${ad} ${yol}`);
      if (f.length) {
        farkli.push(`${ad} ${yol}`);
        // Eksik satırlar önce: bir yan boş ya da başka sayfada kaldıysa hemen görünür
        for (const x of [...f.filter((y) => y.startsWith("-")).slice(0, 8), ...f.filter((y) => y.startsWith("+")).slice(0, 8)]) console.log(`      ${x.slice(0, 220)}`);
      }
    };
    const yollar = process.env.E2E_YOLLAR?.split(",").map((y) => y.trim()).filter(Boolean);
    const menu = (rol: "admin" | "manager" | "staff", sube: string | null) => [
      ...new Set([...NAV_GROUPS.flatMap((g) => g.items), ...NAV_FOOTER, ...(sube === MAGAZA ? MAGAZA_PALETI : [])].filter((x) => x.roles.includes(rol)).map((x) => x.href.split("#")[0])),
    ];
    for (const [kisi, rol, sube] of [
      ["asil", "admin", null],
      ["mudur", "manager", null],
      ["personel", "staff", null],
      ["asil", "admin", MAGAZA],
      ...(process.env.E2E_SUBELER?.split(",").map((x) => x.trim()).filter(Boolean) ?? []).map((x) => ["asil", "admin", x]),
    ] as [KisiAdi, "admin" | "manager" | "staff", string | null][]) {
      const ad = sube ? `${rol} (${sube})` : rol;
      console.log(ad);
      const [yeniB, eskiB] = [await tarayici.newContext({ viewport: { width: 1280, height: 900 }, locale: "tr-TR" }), await tarayici.newContext({ viewport: { width: 1280, height: 900 }, locale: "tr-TR" })];
      const [yeni, eski] = [await yeniB.newPage(), await eskiB.newPage()];
      await karsilastir(ad, yeni, eski, "/giris");
      await girisYap(yeni, k[kisi].eposta, parola);
      await girisYap(eski, k[kisi].eposta, parola);
      if (sube) for (const [b, p] of [[yeniB, PORT], [eskiB, PORT + 1]] as const) await b.addCookies([{ name: BRANCH_COOKIE, value: sube, url: `http://localhost:${p}`, sameSite: "Lax" }]);
      for (const yol of yollar ?? menu(rol, sube)) await karsilastir(ad, yeni, eski, yol);
      if (kisi === "asil" && !sube && !yollar) {
        await karsilastir("konsol", yeni, eski, "/yonetim/giris");
        await girisYap(yeni, k.asil.eposta, parola);
        await girisYap(eski, k.asil.eposta, parola);
        for (const yol of ["/yonetim", "/yonetim/subeler", "/yonetim/yoneticiler"]) await karsilastir("konsol", yeni, eski, yol);
      }
      await yeniB.close();
      await eskiB.close();
    }
  } finally {
    await tarayici.close();
    for (const p of sunucular) await sunucuKapat(p);
    await sql.end();
  }
  console.log(`\n${sayfa} sayfa, ${farkli.length} farklı`);
  if (farkli.length) process.exit(1);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
