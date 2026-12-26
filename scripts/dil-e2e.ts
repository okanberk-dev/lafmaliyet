/**
 * Kişinin dili (docs/DIL.md), gerçek tarayıcıda: panelin derlenmiş hâli kendi portunda ve kendi veritabanında açılır.
 * Tarayıcının dili hep tr-TR: panelin dili tarayıcıdan okunmaz.
 *
 * 1. Giriş sayfası: TR | EN düğmesi sayfayı yenilemeden İngilizceye çevirir, `html[lang]` değişir; yanlış parola iletisi İngilizce.
 * 2. Düğmeyi kullanıp giren, dil seçmemiş müdür: kabuk Türkçe, soru bir kez; Evet deyince kabuk İngilizce.
 * 3. Aynı tarayıcıda ikinci kişi (personel): giriş sayfası cihazın dilinde, soru yok, kabuk Türkçe.
 *    Sayfa hiç yenilenmeden de: düğmeyi kullanıp giren kişi menüden çıkar, aynı sekmede giren sonraki kişiye soru yok.
 * 4. Hesabım: dil düğmesi yenilemeden değiştirir; Hesabım ve Hatırlatıcılarım İngilizce, Türkçe sözcük yok; 1280, 768 ve 320
 *    px'te yatay taşma yok, dil düğmeleri en az 44 px.
 * 5. Arama paleti İngilizce panelde iki dilin sözcüğüyle de bulur.
 * 6. İstemci geçişi: dil seçmemiş yönetici mağaza sayfasından (İngilizce) Genel bakış'a bağlantıyla geçince `html[lang]` tr'ye
 *    döner ve büyük harf Türkçe kuralla yazılır ("ALIŞ & GİDER"); İngilizce seçmiş kişide en'e döner.
 * 7. Kullanıcılar iki dilde: Tümü, kafe ve mağaza, tam ve mağazayla sınırlı yönetici; ekleme adımları, "Giriş bilgileri" ve düzenleme
 *    1280 ve 360 px'te; davet ve düzenleme iki dilde aynı satırı yazar. Yönetici başkasının dilini verir.
 * 8. Yönetim konsolu: girişi ve kabuğu İngilizce.
 * 9. İngilizce mağazanın dil seçmemiş müdürü ve personeli: menüdeki her sayfa İngilizce, sayıyı İngilizce yazar; giriş sayfası
 *    cihazın dilinde kalır, bulunamayan adresin sekmesi de İngilizce, "bazı ekranlar henüz Türkçe" notu yok.
 *    Hesabım'dan Türkçeye geçer, sonraki girişte de Türkçedir; Varsayılan mağazasının diline döndürür. Türkiye mağazasının personeli Türkçe görür.
 *
 *   dropdb --if-exists lm_dil_e2e && createdb lm_dil_e2e
 *   DATABASE_URL=postgres://localhost/lm_dil_e2e npx tsx scripts/predeploy.ts
 *   npx next build
 *   NODE_PATH=<playwright'ın node_modules'ü> E2E_DATABASE_URL=postgres://localhost/lm_dil_e2e npx tsx scripts/dil-e2e.ts
 *
 * Seçenekler (ortam): E2E_PORT (3951), E2E_KANAL (chrome: kurulu Chrome), E2E_EKRAN (ekran görüntülerinin klasörü).
 */

import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import postgres from "postgres";

import { DIL_ONERI_CEREZI, OTURUM_DILI_CEREZI } from "../src/lib/dil/cerez";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { ALL_BRANCHES, BRANCH_COOKIE } from "../src/lib/branches";
import { NAV_FOOTER, NAV_GROUPS } from "../src/components/panel/nav";

import { durul, girisYap, hazirla, MAGAZA, magazaHazirla, sunucuAc, sunucuKapat, tarayiciAc, type Sayfa } from "./dil-e2e-ortak";
import { isLocalDbUrl } from "./test-db";

const DB_URL = process.env.E2E_DATABASE_URL?.trim() ?? "";
const PORT = Number(process.env.E2E_PORT ?? 3951);
const BASE = `http://localhost:${PORT}`;
const EKRAN = process.env.E2E_EKRAN?.trim() || null;

let adim = 0;
const hatalar: string[] = [];
function denetle(kosul: unknown, metin: string): void {
  adim++;
  console.log(`  ${kosul ? "✓" : "✗"} ${metin}`);
  if (!kosul) hatalar.push(metin);
}

const lang = (s: Sayfa) => s.evaluate<string>("document.documentElement.lang");
const metin = (s: Sayfa, secici = "main") => s.evaluate<string>(`document.querySelector(${JSON.stringify(secici)})?.innerText ?? ""`);
const langBekle = (s: Sayfa, d: string) => s.waitForFunction(`document.documentElement.lang === ${JSON.stringify(d)}`, undefined, { timeout: 15_000 }).then(() => true, () => false);
const isaretle = (s: Sayfa) => s.evaluate("void (window.__dilIsareti = 1)");
const yenilenmedi = (s: Sayfa) => s.evaluate<boolean>("window.__dilIsareti === 1");
const sec = (s: Sayfa, d: "tr" | "en", icinde = "") => s.click(`${icinde} [role='radio'][lang='${d}']`.trim());

async function ingilizce(s: Sayfa, ad: string, secici = "main"): Promise<void> {
  // Bağlantının adresi çeviri değildir (/davet?…&dil=en)
  const m = (await metin(s, secici)).replace(/https?:\/\/\S+/g, "");
  const kalan = turkceKalanlar(m, TURKCE_ASCII);
  denetle(m.length > 20 && kalan.length === 0, `${ad}: Türkçe sözcük yok${kalan.length ? ` (${kalan.slice(0, 12).join(", ")})` : ""}`);
}

async function goruntu(s: Sayfa, ad: string, tamSayfa = true): Promise<void> {
  if (EKRAN) await s.screenshot({ path: join(EKRAN, `${ad}.png`), fullPage: tamSayfa });
}

async function main() {
  if (!isLocalDbUrl(DB_URL)) {
    console.error("E2E_DATABASE_URL bu bilgisayardaki, göçleri uygulanmış bir Postgres olmalı: deneme şube ve kişi yazar.");
    process.exit(2);
  }
  if (EKRAN) mkdirSync(EKRAN, { recursive: true });
  const sql = postgres(DB_URL, { max: 2, onnotice: () => {} });
  const parola = randomBytes(18).toString("base64url");
  const k = await hazirla(sql, parola);
  const m = await magazaHazirla(sql, parola);
  const dilOf = async (id: number) => (await sql<{ locale: string | null }[]>`SELECT locale FROM users WHERE id = ${id}`)[0].locale;
  const sunucu = await sunucuAc(process.cwd(), PORT, DB_URL, randomBytes(32).toString("hex"));
  const tarayici = await tarayiciAc();
  const sayfaHatasi = (e: Error) => denetle(false, `sayfa hatası: ${e.message}`);
  try {
    console.log(`Sunucu ${BASE}, tarayıcı ${tarayici.version()}`);
    const ortak = await tarayici.newContext({ viewport: { width: 1280, height: 900 }, locale: "tr-TR" });
    const s = await ortak.newPage();
    s.on("pageerror", sayfaHatasi);

    console.log("1. Giriş sayfası");
    await s.goto(`${BASE}/giris`, { waitUntil: "networkidle" });
    denetle((await lang(s)) === "tr" && /Parola/.test(await metin(s, "body")), "ilk açılış Türkçe");
    await isaretle(s);
    await sec(s, "en");
    denetle((await langBekle(s, "en")) && (await s.waitForFunction("/Password/.test(document.body.innerText)", undefined, { timeout: 15_000 }).then(() => true, () => false)), "EN: sayfa İngilizce");
    denetle(await yenilenmedi(s), "sayfa yenilenmedi");
    await ingilizce(s, "giriş sayfası", "body");
    await goruntu(s, "giris-en");
    await s.fill("input[name='email']", "yok@ornek.test");
    await s.fill("input[name='password']", "yanlis-parola");
    await s.click("form button[type='submit']");
    await s.waitForSelector("form [role='alert']", { timeout: 15_000 }).catch(() => {});
    await ingilizce(s, "yanlış parola iletisi", "body");

    console.log("2. Soru: düğmeyi kullanıp giren müdür");
    await girisYap(s, k.mudur.eposta, parola);
    denetle((await lang(s)) === "tr", "kabuk Türkçe (hesabın dili seçilmemiş)");
    denetle(/Use English for your account/.test(await metin(s, "body")), "soru İngilizce soruluyor");
    await goruntu(s, "soru");
    await isaretle(s);
    await s.click("[data-component='dil-sorusu'] button");
    denetle(await langBekle(s, "en"), "Evet: kabuk İngilizce");
    denetle(await yenilenmedi(s), "sayfa yenilenmedi");
    denetle((await dilOf(k.mudur.id)) === "en", "hesaba yazıldı");
    await s.goto(`${BASE}/panel`, { waitUntil: "networkidle" });
    await durul(s);
    denetle((await lang(s)) === "en" && !/Use English for your account/.test(await metin(s, "body")), "yeniden açılınca İngilizce, soru yok");
    await ingilizce(s, "yan menü", "aside, nav");

    console.log("3. Aynı tarayıcıda ikinci kişi");
    const cerezler = await ortak.cookies();
    denetle(cerezler.some((c) => c.name === "ladmin-oturum-dil" && c.value === "en"), "müdürde ayna çerezi var");
    await s.goto(`${BASE}/panel/hesap`, { waitUntil: "networkidle" });
    await durul(s);
    await s.click("button[aria-haspopup='menu']");
    await s.click("[role='menu'] [role='menuitem']:has-text('Sign out')");
    await s.waitForURL(/\/giris/, { timeout: 30_000 });
    denetle((await langBekle(s, "en")) && !(await ortak.cookies()).some((c) => c.name === "ladmin-oturum-dil"), "çıkışta giriş sayfası cihazın dilinde, ayna silindi");
    await girisYap(s, k.personel.eposta, parola);
    denetle((await langBekle(s, "tr")) && !/Use English|Türkçe kullanılsın/.test(await metin(s, "body")), "personelin kabuğu Türkçe, soru yok");
    denetle((await dilOf(k.personel.id)) === null, "personelin hesabına yazılmadı");

    // Aynı sekmede, sayfa yenilenmeden: düğmeyi kullanan kişi girer, menüden çıkar; sonraki kişi düğmeye dokunmadan girer
    await sql`UPDATE users SET locale = NULL WHERE id = ${k.mudur.id}`;
    const cikis = async (d: string) => {
      await s.click("button[aria-haspopup='menu']");
      await s.click(`[role='menu'] [role='menuitem']:has-text('${d}')`);
      await s.waitForURL(/\/giris/, { timeout: 30_000 });
      await durul(s);
    };
    const oneri = async () => (await ortak.cookies()).some((c) => c.name === DIL_ONERI_CEREZI);
    await cikis("Çıkış");
    await isaretle(s);
    await sec(s, "tr");
    await langBekle(s, "tr");
    await sec(s, "en");
    await langBekle(s, "en");
    await girisYap(s, k.mudur.eposta, parola);
    denetle((await oneri()) && /Use English for your account/.test(await metin(s, "body")), "düğmeyi kullanan kişiye soruldu");
    await cikis("Çıkış");
    await girisYap(s, k.personel.eposta, parola);
    denetle(await yenilenmedi(s), "iki giriş aynı sayfada, yenilenmeden");
    denetle(!(await oneri()) && !/Use English|Türkçe kullanılsın/.test(await metin(s, "body")), "sonraki kişiye soru yok");

    console.log("4. Hesabım");
    await s.goto(`${BASE}/panel/hesap`, { waitUntil: "networkidle" });
    await durul(s);
    await isaretle(s);
    await sec(s, "en", "main");
    denetle((await langBekle(s, "en")) && (await yenilenmedi(s)), "İngilizce seçildi, sayfa yenilenmedi");
    for (const yol of ["/panel/hesap", "/panel/hatirlaticilarim"]) {
      for (const [w, h] of [[1280, 900], [768, 1024], [320, 640]] as const) {
        await s.setViewportSize({ width: w, height: h });
        await s.goto(`${BASE}${yol}`, { waitUntil: "networkidle" });
        await durul(s);
        const [sw, cw] = await s.evaluate<[number, number]>("[document.documentElement.scrollWidth, document.documentElement.clientWidth]");
        denetle(sw <= cw, `${yol} ${w} px: yatay taşma yok (${sw} / ${cw})`);
        if (w !== 768) await ingilizce(s, `${yol} ${w} px`);
        await goruntu(s, `${yol.split("/").pop()}-${w}`);
        const tasan = await s.evaluate<number>("[...document.querySelectorAll('main [role=radio]')].filter((e) => e.scrollWidth > e.clientWidth + 1).length");
        denetle(tasan === 0, `${yol} ${w} px: düğme yazıları kutusuna sığıyor`);
        for (const o of yol === "/panel/hesap" ? await s.$$("main [role='radio'][lang]") : []) {
          const b = (await o.isVisible()) ? await o.boundingBox() : null;
          if (b) denetle(b.height >= 43.5 && b.width >= 43.5, `dil düğmesi ${w} px'te ${Math.round(b.width)}x${Math.round(b.height)}`);
        }
      }
    }
    await s.setViewportSize({ width: 1280, height: 900 });

    console.log("5. Arama paleti (yönetici, İngilizce)");
    await sql`UPDATE users SET locale = 'en' WHERE id = ${k.asil.id}`;
    const y = await tarayici.newContext({ viewport: { width: 1280, height: 900 }, locale: "tr-TR" });
    const a = await y.newPage();
    a.on("pageerror", sayfaHatasi);
    await a.goto(`${BASE}/giris`, { waitUntil: "networkidle" });
    await girisYap(a, k.asil.eposta, parola);
    for (const [aranan, beklenen] of [["expenses", /Expenses/], ["gider", /Expenses/], ["fatura", /Invoices/]] as const) {
      await a.keyboard.press("Control+k");
      await a.waitForSelector("[role='dialog'] [role='combobox']", { timeout: 10_000 });
      await a.fill("[role='dialog'] [role='combobox']", aranan);
      await a.waitForFunction("document.querySelectorAll('[role=dialog] [role=option]').length > 0", undefined, { timeout: 10_000 }).catch(() => {});
      const m = await metin(a, "[role='dialog'] [role='listbox']");
      denetle(beklenen.test(m), `"${aranan}": ${m.split("\n").slice(0, 3).join(" / ")}`);
      await a.keyboard.press("Escape");
      await a.waitForFunction("!document.querySelector('[role=dialog] [role=combobox]')", undefined, { timeout: 10_000 }).catch(() => {});
    }

    console.log("6. İstemci geçişinde sayfanın dili");
    const menu = "aside a[href='/panel']";
    // Büyük harfli başlıkların harf kuralı sayfanın dilinden gelir: menünün grup adı aynı kuralla yazdırılır
    const buyukHarf = () =>
      a.evaluate<string>("(() => { const e = document.createElement('p'); e.style.textTransform = 'uppercase'; e.textContent = 'Alış & gider'; document.querySelector('aside').append(e); const m = e.innerText; e.remove(); return m; })()");
    await y.addCookies([{ name: BRANCH_COOKIE, value: MAGAZA, url: BASE, sameSite: "Lax" }]);
    for (const [dil, kabuk] of [[null, "tr"], ["en", "en"]] as const) {
      await sql`UPDATE users SET locale = ${dil} WHERE id = ${k.asil.id}`;
      await a.goto(`${BASE}/panel/magaza/urunler`, { waitUntil: "networkidle" });
      await durul(a);
      denetle(/Products/.test(await metin(a)), `${dil ?? "seçimsiz"}: mağaza sayfası İngilizce`);
      await isaretle(a);
      await a.click(menu);
      await a.waitForURL(/\/panel$/, { timeout: 30_000 });
      await durul(a);
      denetle((await lang(a)) === kabuk && (await yenilenmedi(a)), `${dil ?? "seçimsiz"}: bağlantıyla geçince html[lang] ${kabuk}`);
      if (dil === null) {
        const b = await buyukHarf();
        denetle(b === "ALIŞ & GİDER", `büyük harf Türkçe kuralla ("${b}")`);
      }
    }
    await y.addCookies([{ name: BRANCH_COOKIE, value: "tuzla", url: BASE, sameSite: "Lax" }]);

    console.log("7. Kullanıcılar: iki dilde sayfa, davet, düzenleme; başkasının dili");
    const [sinirli] = await sql<{ id: number }[]>`
      INSERT INTO users (name, email, role, branch_scoped, password_hash) SELECT 'Scoped E2E', 'e2e-dil-limited@ornek.test', 'admin', true, password_hash FROM users WHERE id = ${k.asil.id}
      ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, active = true RETURNING id`;
    await sql`INSERT INTO user_branch_scopes (user_id, branch_id) VALUES (${sinirli.id}, ${MAGAZA}) ON CONFLICT DO NOTHING`;
    const sb = await tarayici.newContext({ viewport: { width: 1280, height: 900 }, locale: "tr-TR" });
    const l = await sb.newPage();
    l.on("pageerror", sayfaHatasi);
    await l.goto(`${BASE}/giris`, { waitUntil: "networkidle" });
    await girisYap(l, "e2e-dil-limited@ornek.test", parola);
    /** Pencerenin ya da sayfanın dili ve sığması, 1280 ve 360 px'te (sayfa 320'de de) */
    const OLCU = {
      main: "((e) => [e.scrollWidth, e.clientWidth])(document.querySelector('main') ?? document.body)",
      "dialog[open]": "((e) => [e.scrollWidth, e.clientWidth])(document.querySelector('dialog[open]') ?? document.body)",
    } as const;
    const bak = async (p: Sayfa, dil: "tr" | "en", ad: string, secici: keyof typeof OLCU = "main") => {
      for (const w of secici === "main" ? [1280, 360, 320] : [1280, 360]) {
        await p.setViewportSize({ width: w, height: w === 1280 ? 900 : 740 });
        await new Promise((r) => setTimeout(r, 400));
        const [sw, cw] = await p.evaluate<[number, number]>(OLCU[secici]);
        const [bw, dw] = await p.evaluate<[number, number]>("[document.documentElement.scrollWidth, document.documentElement.clientWidth]");
        denetle(sw <= cw && bw <= dw, `${ad} ${w} px: yatay taşma yok (${sw} / ${cw}, ${bw} / ${dw})`);
        if (dil === "en") await ingilizce(p, `${ad} ${w} px`, secici);
        if (w !== 320) await goruntu(p, `${ad.replace(/[^a-z0-9]+/gi, "-")}-${w}`, secici === "main");
      }
      await p.setViewportSize({ width: 1280, height: 900 });
    };
    const kisiAc = async (p: Sayfa, dil: "tr" | "en", ad: string) => {
      await p.click(`tr button[aria-label='${dil === "en" ? `Edit ${ad}` : `${ad} kullanıcısını düzenle`}']`);
      await p.waitForSelector("dialog[open] #u-n", { timeout: 10_000 });
    };
    const satirlar: Record<string, unknown>[] = [];
    for (const dil of ["en", "tr"] as const) {
      await sql`UPDATE users SET locale = ${dil} WHERE id IN (${k.asil.id}, ${sinirli.id})`;
      for (const [ad, p, baglam, sube] of [["tam tumu", a, y, ALL_BRANCHES], ["tam kafe", a, y, "tuzla"], ["tam magaza", a, y, MAGAZA], ["sinirli magaza", l, sb, MAGAZA]] as const) {
        await baglam.addCookies([{ name: BRANCH_COOKIE, value: sube, url: BASE, sameSite: "Lax" }]);
        await p.goto(`${BASE}/panel/kullanicilar`, { waitUntil: "networkidle" });
        await durul(p);
        const baslik = await p.evaluate<string>("document.title");
        denetle((dil === "en" ? /^Users & roles/ : /^Kullanıcılar & roller/).test(baslik), `${dil} ${ad}: sekmenin adı (${baslik})`);
        await bak(p, dil, `${dil} ${ad}`);
      }
      // Sınırlı yönetici mağazasına davet eder; kişi pasif yapılır, yeni adıyla kaydedilir
      const eposta = `e2e-dil-invite-${dil}@ornek.test`;
      await sql`DELETE FROM users WHERE email = ${eposta}`;
      await l.click(`main button:has-text('${dil === "en" ? "Add user" : "Kullanıcı ekle"}')`);
      await l.waitForSelector("dialog[open] #nu-n", { timeout: 10_000 });
      // Boş adımda uyarılar okuyanın dilinde
      await l.click("dialog[open] button[value='next']");
      await bak(l, dil, `${dil} ekle kisi`, "dialog[open]");
      await l.fill("#nu-n", "Ivy Invited");
      await l.fill("#nu-e", eposta);
      await l.click("dialog[open] button[value='next']");
      await l.waitForSelector("#nu-branch", { timeout: 10_000 });
      await bak(l, dil, `${dil} ekle rol`, "dialog[open]");
      // Mağazası olan sınırlı yöneticide şube zorunlu: seçilmeden sonraki adım açılmaz
      // Rol açıklaması seçilen şubeyi izler: seçilmeden kafelerin, mağaza seçilince mağazanın işi
      const personelAciklamasi = () => l.evaluate<string>("document.querySelector(\"input[name='nu-role'][value='staff']\").closest('label').innerText");
      const subesiz = await personelAciklamasi();
      await l.selectOption("#nu-branch", MAGAZA);
      const magazada = await personelAciklamasi();
      denetle((dil === "en" ? /waste and comps/ : /zayi ve ikram/).test(subesiz) && (dil === "en" ? /goods receipts/ : /mal kabul/).test(magazada), `${dil}: rol açıklaması seçilen şubeyle değişti`);
      await l.click("dialog[open] button[value='next']");
      await l.waitForSelector("input[name='nu-mode']", { timeout: 10_000, state: "attached" });
      await l.click(`dialog[open] label:has-text('${dil === "en" ? "Send an invitation link" : "Davet bağlantısı gönder"}')`);
      await bak(l, dil, `${dil} ekle parola`, "dialog[open]");
      await l.click("dialog[open] button[value='finish']");
      denetle(await l.waitForFunction("/davet\\?t=/.test([...document.querySelectorAll('dialog[open]')].map((e) => e.innerText + [...e.querySelectorAll('input,textarea')].map((x) => x.value).join(' ')).join(' '))", undefined, { timeout: 20_000 }).then(() => true, () => false), `${dil}: davet bağlantısı gösterildi`);
      await bak(l, dil, `${dil} giris bilgileri`, "dialog[open]");
      await l.goto(`${BASE}/panel/kullanicilar`, { waitUntil: "networkidle" });
      await durul(l);
      await kisiAc(l, dil, "Ivy Invited");
      await bak(l, dil, `${dil} duzenle`, "dialog[open]");
      await l.fill("#u-n", "Ivy Renamed");
      await l.click("dialog[open] button[type='submit']");
      let satir: Record<string, unknown> | undefined;
      for (let i = 0; i < 40 && satir?.name !== "Ivy Renamed"; i++) {
        [satir] = await sql`SELECT name, role, branch_id, active, locale, branch_scoped FROM users WHERE email = ${eposta}`;
        if (satir?.name !== "Ivy Renamed") await new Promise((r) => setTimeout(r, 250));
      }
      satirlar.push(satir ?? {});
      await l.waitForFunction("/User saved|Kullanıcı kaydedildi/.test(document.body.innerText)", undefined, { timeout: 10_000 }).catch(() => {});
      denetle((await metin(l, "body")).includes(dil === "en" ? "User saved" : "Kullanıcı kaydedildi"), `${dil}: kaydedildi bildirimi`);
      await goruntu(l, `${dil}-kaydedildi`, false);
    }
    denetle(satirlar[0].name === "Ivy Renamed" && satirlar[0].branch_id === MAGAZA && JSON.stringify(satirlar[0]) === JSON.stringify(satirlar[1]), `davet ve düzenleme iki dilde aynı satır (${JSON.stringify(satirlar)})`);
    await sb.close();
    await sql`UPDATE users SET locale = 'en' WHERE id = ${k.asil.id}`;
    await y.addCookies([{ name: BRANCH_COOKIE, value: "tuzla", url: BASE, sameSite: "Lax" }]);
    await a.goto(`${BASE}/panel/kullanicilar`, { waitUntil: "networkidle" });
    await durul(a);
    await kisiAc(a, "en", k.personel.ad);
    await a.waitForSelector("dialog[open] [role='radio'][lang='tr']", { timeout: 10_000 });
    await sec(a, "tr", "dialog[open]");
    await goruntu(a, "kullanici-dili");
    await a.click("dialog[open] button[type='submit']");
    let yazildi = false;
    for (let i = 0; i < 40 && !yazildi; i++) {
      yazildi = (await dilOf(k.personel.id)) === "tr";
      if (!yazildi) await new Promise((r) => setTimeout(r, 250));
    }
    denetle(yazildi, "personelin dili Türkçe olarak yazıldı");

    console.log("8. Yönetim konsolu");
    const kb = await tarayici.newContext({ viewport: { width: 1280, height: 900 }, locale: "tr-TR" });
    const c = await kb.newPage();
    c.on("pageerror", sayfaHatasi);
    await c.goto(`${BASE}/yonetim/giris`, { waitUntil: "networkidle" });
    await sec(c, "en");
    denetle(await langBekle(c, "en"), "konsolun girişi İngilizce");
    await ingilizce(c, "konsolun girişi", "body");
    await girisYap(c, k.asil.eposta, parola);
    denetle((await langBekle(c, "en")) && /Management console/.test(await metin(c, "body")), "konsolun kabuğu İngilizce");
    await goruntu(c, "konsol-en");

    console.log("9. İngilizce mağazanın dil seçmemiş müdürü ve personeli");
    for (const [rol, kisi] of [["manager", m.keMudur], ["staff", m.kePersonel]] as const) {
      const b = await tarayici.newContext({ viewport: { width: 1280, height: 900 }, locale: "tr-TR" });
      const p = await b.newPage();
      p.on("pageerror", sayfaHatasi);
      const aynaVar = async () => (await b.cookies()).some((x) => x.name === OTURUM_DILI_CEREZI && x.value === "en");
      await p.goto(`${BASE}/giris?parola=yeni`, { waitUntil: "networkidle" });
      denetle((await lang(p)) === "tr", `${rol}: giriş sayfası cihazın dilinde`);
      await girisYap(p, kisi.eposta, parola);
      denetle((await langBekle(p, "en")) && (await aynaVar()), `${rol}: seçmeden kabuk İngilizce`);
      denetle(!/Use English|Türkçe kullanılsın/.test(await metin(p, "body")), `${rol}: soru yok`);
      const yollar = [...new Set([...NAV_GROUPS.flatMap((g) => g.items), ...NAV_FOOTER].filter((x) => (x.roles as readonly string[]).includes(rol)).map((x) => x.href.split("#")[0]))];
      // Bulunamayan adres rolün açabildiği bir bölümün altında: açamadığı adres kendi ana sayfasına döner
      for (const yol of [...yollar, "/panel/hesap", "/panel/kasa/yok"]) {
        await p.goto(`${BASE}${yol}`, { waitUntil: "networkidle" });
        await durul(p);
        denetle((await lang(p)) === "en", `${rol} ${yol}: html[lang] en`);
        await ingilizce(p, `${rol} ${yol}`, "body");
        const ad = await p.evaluate<string>("document.title");
        denetle(turkceKalanlar(ad, TURKCE_ASCII).length === 0, `${rol} ${yol}: sekmenin adı (${ad})`);
        if (yol === "/panel/kasa/yok") denetle(ad === "Page not found · Asil admin panel", `${rol} ${yol}: ${ad}`);
        if (yol === "/panel/hesap") denetle(/Some screens are still in Turkish/.test(await metin(p)) === false, `${rol}: Türkçe kalan ekran notu yok`);
      }
      // Kasa raporu'nun kutusu İngilizce yazımı okur, Türkçe yazımı tahmin etmez
      await p.goto(`${BASE}/panel/kasa`, { waitUntil: "networkidle" });
      await durul(p);
      if (rol === "manager") await p.click("main a:has-text('Enter the report'), main button:has-text('Enter the report')");
      await p.waitForSelector("main [id$='k-cash']", { timeout: 15_000 }).catch(() => {});
      await p.fill("main [id$='k-cash']", "1,250.50").catch(() => denetle(false, `${rol}: Kasa raporu'nun nakit kutusu bulunamadı`));
      denetle(/1,250\.50/.test(await p.evaluate<string>("document.querySelector(\"main [id$='k-cash']\")?.value ?? ''")) && !/1\.250,50/.test(await metin(p)), `${rol}: tutar İngilizce yazımla`);
      await goruntu(p, `magaza-${rol}-kasa`);
      // Türkçeye geçiş, sonraki giriş, geri dönüş
      await p.goto(`${BASE}/panel/hesap`, { waitUntil: "networkidle" });
      await durul(p);
      await isaretle(p);
      await sec(p, "tr", "main");
      denetle((await langBekle(p, "tr")) && (await yenilenmedi(p)) && (await dilOf(kisi.id)) === "tr" && !(await aynaVar()), `${rol}: Türkçe seçti, kabuk Türkçe`);
      await p.goto(`${BASE}/panel/kasa`, { waitUntil: "networkidle" });
      await durul(p);
      denetle((await lang(p)) === "tr" && /Kasa/.test(await metin(p)), `${rol}: Türkçe seçen kişinin sayfaları Türkçe`);
      await b.clearCookies();
      await p.goto(`${BASE}/giris`, { waitUntil: "networkidle" });
      await girisYap(p, kisi.eposta, parola);
      denetle((await langBekle(p, "tr")) && !(await aynaVar()), `${rol}: sonraki girişte de Türkçe`);
      await sql`UPDATE users SET locale = NULL WHERE id = ${kisi.id}`;
      await p.goto(`${BASE}/panel/hesap`, { waitUntil: "networkidle" });
      denetle(await langBekle(p, "en"), `${rol}: seçimi kalkınca mağazasının dili`);
      await b.close();
    }
    const tb = await tarayici.newContext({ viewport: { width: 1280, height: 900 }, locale: "tr-TR" });
    const t = await tb.newPage();
    await t.goto(`${BASE}/giris`, { waitUntil: "networkidle" });
    await girisYap(t, m.trPersonel.eposta, parola);
    denetle((await lang(t)) === "tr" && !(await tb.cookies()).some((x) => x.name === OTURUM_DILI_CEREZI), "Türkiye mağazasının personeli Türkçe görür, çerezi yok");
    await tb.close();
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
