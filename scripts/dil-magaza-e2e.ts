/**
 * Mağazanın ekranları İngilizce (docs/DIL.md › Hangi ekran İngilizce), gerçek tarayıcıda ve telefon genişliğinde: Kenya
 * mağazasının müdürü ve personeli (dili İngilizce seçilmiş) mağazanın her yolunu, belgelerin her türünü ve durumunu açar;
 * İngilizce seçmiş yönetici de mağaza seçiliyken aynı sayfaları, mağazanın Satışlar'ını ve Kaçak raporunu.
 *
 * 1. Her sayfada görünen metin, erişilebilir adlar (aria-label, placeholder, title, alt), sekmenin adı ve baskı görünümü
 *    İngilizce: Türkçe harfli ya da harfsiz Türkçe sözcük yok; yatay taşma yok.
 * 2. Sayfanın içindeki her düğmeye bir kez basılır (pencere, uyarı, doğrulama iletisi, bildirim): çıkan metin de İngilizce.
 * 3. Kafenin adı yok: menüdeki her yolda (başka dilimlerin ekranları dahil), tanınmayan adreste, davet ve parola yenileme
 *    sayfasında; sayfanın başındaki açıklamada ve uygulama bildiriminde; kenar çubuğunda şubenin ve panelin adı.
 * 4. Aynı müdür Türkçe seçince mağaza ekranlarında `lang="en"` bölge kalmaz.
 * 5. Mağaza seçiliyken yönetici ve kafenin müdürü bugünkü adı görür (kenar çubuğunda L'Affogato).
 *
 *   dropdb --if-exists lm_dil_e2e && createdb lm_dil_e2e
 *   DATABASE_URL=postgres://localhost/lm_dil_e2e npx tsx scripts/predeploy.ts
 *   npx next build
 *   NODE_PATH=<playwright'ın node_modules'ü> E2E_DATABASE_URL=postgres://localhost/lm_dil_e2e npx tsx scripts/dil-magaza-e2e.ts
 *
 * Seçenekler (ortam): E2E_PORT (3955), E2E_KANAL (chrome: kurulu Chrome), E2E_KLASOR (derlenmiş panel başka klasördeyse),
 * E2E_KISI (mudur | personel | yonetici: yalnız o kişi), E2E_DUGMESIZ=1 (2. adım atlanır).
 */

import { randomBytes } from "node:crypto";

import postgres from "postgres";

import { MAGAZA_PALETI, NAV_FOOTER, NAV_GROUPS } from "../src/components/panel/nav";
import { BRANCH_COOKIE } from "../src/lib/branches";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { generateToken, hashToken } from "../src/server/auth/tokens";

import { acikSayimDurumu, durul, girisYap, hazirla, MAGAZA, MAGAZA_ADI, magazaHazirla, sunucuAc, sunucuKapat, tarayiciAc, type Kisi, type Sayfa } from "./dil-e2e-ortak";
import { isLocalDbUrl } from "./test-db";

const DB_URL = process.env.E2E_DATABASE_URL?.trim() ?? "";
const PORT = Number(process.env.E2E_PORT ?? 3955);
const BASE = `http://localhost:${PORT}`;
const TELEFON = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "tr-TR" };

let adim = 0;
const hatalar: string[] = [];
function denetle(kosul: unknown, metin: string): void {
  adim++;
  if (!kosul) {
    hatalar.push(metin);
    console.log(`  ✗ ${metin}`);
  }
}

const OKU = `(() => {
  const n = [];
  for (const e of document.querySelectorAll("[aria-label],[placeholder],[title],[alt]"))
    for (const a of ["aria-label", "placeholder", "title", "alt"]) { const v = e.getAttribute(a); if (v) n.push(v); }
  return document.title + "\\n" + document.body.innerText + "\\n" + n.join("\\n");
})()`;
/** Sayfanın görünmeyen yazıları: başlıktaki açıklama ve adlar, telefona yüklenen uygulamanın bildirimi */
const BASTAKILER = `(async () => [...document.head.querySelectorAll("title,meta[name][content],meta[property][content]")].map((e) => e.content ?? e.textContent).join("\\n") + "\\n" + (await (await fetch("/manifest.webmanifest")).text()))()`;
/** Bildirim kutusunun kısayol adı ("Notifications alt+T") metin değildir */
const oku = async (s: Sayfa) => (await s.evaluate<string>(OKU)).replace(/alt\+T/g, "");
const git = async (s: Sayfa, yol: string) => {
  // Yalnız `#` farkı sayfayı yenilemez: önce boş sayfa
  if (yol.includes("#")) await s.goto("about:blank");
  await s.goto(`${BASE}${yol}`, { waitUntil: "networkidle" }).catch(() => {});
  await durul(s);
};

/** Türkçe sözcüğün geçtiği satır: neyin kaçtığı günlükten bulunsun */
const satirlari = (metin: string, kalan: string[]) => [...new Set(metin.split("\n").filter((x) => kalan.some((k) => x.includes(k))))].slice(0, 6).map((x) => x.trim().slice(0, 140));
function ingilizce(metin: string, ad: string): void {
  const kalan = turkceKalanlar(metin, TURKCE_ASCII);
  denetle(metin.length > 40 && kalan.length === 0, `${ad}: ${kalan.length ? `Türkçe sözcük: ${kalan.slice(0, 10).join(", ")}\n      ${satirlari(metin, kalan).join("\n      ")}` : "sayfa boş"}`);
}

const DUGMELER = "[...document.querySelectorAll('main button, main summary, main [role=tab]')].filter((e) => !e.disabled && e.getClientRects().length > 0)";

async function main() {
  if (!isLocalDbUrl(DB_URL)) {
    console.error("E2E_DATABASE_URL bu bilgisayardaki, göçleri uygulanmış bir Postgres olmalı: deneme şube ve kişi yazar.");
    process.exit(2);
  }
  const sql = postgres(DB_URL, { max: 2, onnotice: () => {} });
  const parola = randomBytes(18).toString("base64url");
  const kafe = await hazirla(sql, parola);
  const k = await magazaHazirla(sql, parola);
  await sql`UPDATE users SET locale = 'en' WHERE id IN (${k.keMudur.id}, ${k.kePersonel.id})`;
  const belgeler = await sql<{ id: number; tur: string; durum: string }[]>`SELECT id, tur, durum FROM magaza_stok_belgeleri WHERE branch_id = ${MAGAZA} ORDER BY id`;
  const [{ id: urun }] = await sql<{ id: number }[]>`SELECT id FROM perakende_urunler WHERE branch_id = ${MAGAZA} ORDER BY id LIMIT 1`;
  const TUR_YOLU: Record<string, string> = { sayim: "sayim", mal_kabul: "mal-kabul", cikis: "stok-cikisi", transfer: "depo-transferi" };
  // Açık sayımın sayfası her durumunda: `#`dan sonrası durum (adres değil)
  const DURUMLAR = ["sayiliyor", "kasada", "incelemede", "onaylandi"] as const;
  const acik = belgeler.find((b) => b.tur === "sayim")!.id;
  const ortakYollar = [
    ...Object.values(TUR_YOLU).flatMap((t) => [`/panel/magaza/${t}`, `/panel/magaza/${t}/yeni`]),
    ...DURUMLAR.map((d) => `/panel/magaza/sayim/${acik}#${d}`),
    ...belgeler.filter((b) => b.id !== acik).map((b) => `/panel/magaza/${TUR_YOLU[b.tur]}/${b.id}`),
    "/panel/magaza/urun-bul",
    "/panel/hesap",
    "/panel/hatirlaticilarim",
    "/panel/yardim/personel",
  ];
  const mudurYollari = ["/panel/magaza/urunler", "/panel/magaza/urunler?gorunum=agac", "/panel/magaza/urunler/yeni", `/panel/magaza/urunler/${urun}`, "/panel/magaza/urunler/ice-aktar", "/panel/magaza/stok", "/panel/magaza/depolar", ...ortakYollar, ...belgeler.filter((b) => b.tur === "sayim" || b.tur === "mal_kabul").map((b) => `/panel/magaza/${TUR_YOLU[b.tur]}/${b.id}/dosya`)];
  const menu = (rol: "manager" | "staff") => [...new Set([...NAV_GROUPS.flatMap((g) => g.items), ...NAV_FOOTER, ...MAGAZA_PALETI].filter((x) => x.roles.includes(rol)).map((x) => x.href.split("#")[0]))];

  // Geçen ayın Satışlar'ı: kasa raporlarından dolan ay bilgisi formu ve elle yazılmış eski satır
  const ay = new Date(Date.now() - 32 * 86_400_000).toISOString().slice(0, 7);
  await sql`DELETE FROM cash_reports WHERE branch_id = ${MAGAZA} AND date LIKE ${`${ay}-%`}`;
  for (const gun of ["01", "02", "04"]) await sql`INSERT INTO cash_reports (date, branch_id, z_total, cash, card, discounts, off_revenue, submitted_by_name) VALUES (${`${ay}-${gun}`}, ${MAGAZA}, 50000, 20000, 30000, 500, 250, ${k.keMudur.ad})`;
  await sql`INSERT INTO months (month, branch_id, discounts) VALUES (${ay}, ${MAGAZA}, 1200) ON CONFLICT (month, branch_id) DO UPDATE SET open_days = NULL, pos_revenue = NULL, discounts = 1200, off_revenue = NULL, note = NULL`;
  await sql`DELETE FROM sales_lines WHERE branch_id = ${MAGAZA} AND month = ${ay}`;
  await sql`INSERT INTO sales_lines (month, branch_id, pos_name, qty, revenue) VALUES (${ay}, ${MAGAZA}, 'Bath Towel 3', 4, 7960)`;
  const yoneticiYollari = [`/panel/satislar?ay=${ay}`, "/panel/satislar", "/panel/raporlar/kacak", ...mudurYollari.filter((y) => y.startsWith("/panel/magaza"))];

  const sunucu = await sunucuAc(process.env.E2E_KLASOR?.trim() || process.cwd(), PORT, DB_URL, randomBytes(32).toString("hex"));
  const tarayici = await tarayiciAc();
  const ac = async (kisi: Kisi, o: Record<string, unknown> = TELEFON) => {
    const b = await tarayici.newContext(o);
    const s = await b.newPage();
    s.on("pageerror", (e) => denetle(false, `sayfa hatası (${kisi.ad}, ${s.url()}): ${e.message.slice(0, 200)}`));
    await s.goto(`${BASE}/giris`, { waitUntil: "networkidle" });
    await girisYap(s, kisi.eposta, parola);
    return { b, s };
  };
  try {
    for (const [ad, kisi, rol, yollar] of [
      ["mudur", k.keMudur, "manager", mudurYollari],
      ["personel", k.kePersonel, "staff", ortakYollar],
      ["yonetici", kafe.asil, "admin", yoneticiYollari],
    ] as const) {
      if (process.env.E2E_KISI && process.env.E2E_KISI !== ad) continue;
      if (rol === "admin") await sql`UPDATE users SET locale = 'en' WHERE id = ${kisi.id}`;
      const { b, s } = await ac(kisi);
      if (rol === "admin") await b.addCookies([{ name: BRANCH_COOKIE, value: MAGAZA, url: BASE, sameSite: "Lax" }]);
      console.log(`${ad}: ${yollar.length} sayfa`);
      const basilan = new Set<string>();
      for (const yol of yollar) {
        // Açık sayım varken "Sayım aç" onu açar: o sayfada açık sayım yok
        const durum = yol === "/panel/magaza/sayim/yeni" ? "iptal" : (DURUMLAR.find((d) => d === yol.split("#")[1]) ?? "sayiliyor");
        await acikSayimDurumu(sql, MAGAZA, durum);
        await git(s, yol);
        denetle((await s.evaluate<string>("location.pathname")) === yol.split(/[?#]/)[0], `${ad} ${yol}: açılmadı (${await s.evaluate<string>("location.pathname")})`);
        const metin = await oku(s);
        ingilizce(metin, `${ad} ${yol}`);
        if (rol !== "admin") denetle(!/affogato/i.test(metin), `${ad} ${yol}: kafenin adı`);
        const [sw, cw] = await s.evaluate<[number, number]>("[document.documentElement.scrollWidth, document.documentElement.clientWidth]");
        denetle(sw <= cw, `${ad} ${yol}: yatay taşma (${sw} / ${cw})`);
        await s.emulateMedia({ media: "print" });
        ingilizce(await oku(s), `${ad} ${yol} (baskı)`);
        await s.emulateMedia({ media: "screen" });
        // Hesabım ve Hatırlatıcılarım'ın düğmeleri scripts/dil-e2e.ts'te (dil düğmesi kişinin dilini değiştirir)
        if (process.env.E2E_DUGMESIZ || !/^\/panel\/(magaza|satislar|raporlar)/.test(yol)) continue;
        const kalip = yol.replace(/\d+/g, "N");
        const adlar = await s.evaluate<string[]>(`${DUGMELER}.map((e) => (e.getAttribute("aria-label") || e.innerText || e.textContent || "").replace(/\\s+/g, " ").trim())`);
        let basildi = false;
        for (const [i, dugme] of adlar.entries()) {
          const imza = `${kalip} ${dugme.replace(/\d+/g, "#")}`;
          if (basilan.has(imza)) continue;
          basilan.add(imza);
          if (basildi) {
            await acikSayimDurumu(sql, MAGAZA, durum);
            await git(s, yol);
          }
          await s.evaluate(`void ${DUGMELER}[${i}]?.click()`).catch(() => {});
          await new Promise((r) => setTimeout(r, 700));
          basildi = true;
          if (!new URL(s.url()).pathname.startsWith("/panel/magaza") && new URL(s.url()).pathname !== yol.split(/[?#]/)[0]) continue;
          ingilizce(await oku(s).catch(() => ""), `${ad} ${yol} › "${dugme.slice(0, 40)}"`);
        }
      }
      console.log(`  ${basilan.size} düğme`);
      if (rol !== "admin") {
        const bas = await s.evaluate<string>(BASTAKILER);
        denetle(/Asil yönetim paneli/.test(bas) && !/affogato/i.test(bas), `${ad}: sayfanın başında ya da uygulama bildiriminde kafenin adı`);
      }
      for (const yol of rol === "admin" ? [] : [...menu(rol), "/panel/olmayan-sayfa"]) {
        await git(s, yol);
        denetle(!/affogato/i.test(await oku(s)), `${ad} ${yol}: kafenin adı: ${(await oku(s)).split("\n").find((x) => /affogato/i.test(x))?.slice(0, 160)}`);
      }
      if (ad === "mudur") {
        await sql`UPDATE users SET locale = 'tr' WHERE id = ${kisi.id}`;
        for (const yol of mudurYollari.filter((y) => y.startsWith("/panel/magaza"))) {
          await git(s, yol);
          denetle((await s.evaluate<number>("document.querySelectorAll('main [lang=en]').length")) === 0, `Türkçe seçen müdür ${yol}: İngilizce bölge`);
        }
        await sql`UPDATE users SET locale = 'en' WHERE id = ${kisi.id}`;
      }
      await b.close();
    }

    // İngilizce seçen yönetici, mağaza seçiliyken: Yardım'ın başlığı ve ekran listesi (işletme geneli cevaplar Türkçe)
    await sql`UPDATE users SET locale = 'en' WHERE id = ${kafe.asil.id}`;
    const yonetici = await ac(kafe.asil);
    await yonetici.b.addCookies([{ name: BRANCH_COOKIE, value: MAGAZA, url: BASE, sameSite: "Lax" }]);
    await git(yonetici.s, "/panel/yardim");
    const yardim = await yonetici.s.evaluate<string>("[document.title, [...document.querySelectorAll('main header')].filter((e) => e.getClientRects().length).map((e) => e.innerText).join('\\n'), document.querySelector('main div[lang=en] > div[lang=en]')?.innerText].join('\\n')");
    ingilizce(yardim, "yönetici /panel/yardim");
    denetle(/^Help · Asil admin panel\nHelp\n/.test(yardim) && /\nScreens\n/.test(yardim), `yönetici /panel/yardim: ${yardim.slice(0, 160)}`);
    await yonetici.b.close();
    await sql`UPDATE users SET locale = NULL WHERE id = ${kafe.asil.id}`;

    console.log("Bağlantı sayfaları ve kenar çubuğu");
    const misafir = await tarayici.newContext(TELEFON);
    const m = await misafir.newPage();
    for (const [kisi, tur, kafeninki] of [[k.keMudur, "invite", false], [k.keMudur, "reset", false], [kafe.mudur, "invite", true]] as const) {
      const ham = generateToken();
      await sql`INSERT INTO user_tokens (user_id, kind, token_hash, expires_at) VALUES (${kisi.id}, ${tur}, ${hashToken(ham)}, now() + interval '1 hour')`;
      await m.goto(`${BASE}/davet?t=${ham}&dil=en`, { waitUntil: "networkidle" });
      await m.waitForSelector("input[type='password']", { timeout: 15_000 }).catch(() => denetle(false, `davet (${tur}) açılmadı`));
      const metin = await oku(m);
      denetle(/affogato/i.test(metin) === kafeninki, `davet (${tur}, ${kisi.ad}): kafenin adı ${kafeninki ? "yok" : "var"}`);
      // İlk satır sekmenin adı: her hesapta panelin adı
      denetle(/Asil admin panel/.test(metin.split("\n").slice(1).join("\n")) === !kafeninki, `davet (${tur}, ${kisi.ad}): panelin adı`);
      ingilizce(metin, `davet (${tur})`);
    }
    await misafir.close();
    const MASAUSTU = { viewport: { width: 1280, height: 900 }, locale: "tr-TR" };
    for (const [kisi, sube, beklenen] of [
      [k.kePersonel, null, [MAGAZA_ADI, "Asil admin panel"]],
      [k.trMudur, null, ["Moda E2E", "Asil yönetim paneli"]],
      [kafe.asil, MAGAZA, ["L'Affogato", "Yönetim paneli"]],
      [kafe.mudur, null, ["L'Affogato", "Yönetim paneli"]],
      [kafe.personel, null, ["L'Affogato", "Yönetim paneli"]],
    ] as const) {
      const { b, s } = await ac(kisi, MASAUSTU);
      if (sube) await b.addCookies([{ name: BRANCH_COOKIE, value: sube, url: BASE, sameSite: "Lax" }]);
      await git(s, "/panel/hesap");
      const ust = (await s.evaluate<string>("[...document.querySelectorAll('aside a[aria-label]')].find((e) => e.getClientRects().length)?.innerText ?? ''")).split("\n").filter(Boolean);
      denetle(JSON.stringify(ust) === JSON.stringify(beklenen), `kenar çubuğu (${kisi.ad}${sube ? `, ${sube} seçili` : ""}): ${ust.join(" / ")}`);
      await b.close();
    }
  } finally {
    await tarayici.close();
    await sunucuKapat(sunucu);
    await sql.end();
  }
  console.log(`\n${adim} denetim, ${hatalar.length} hata`);
  if (hatalar.length) process.exit(1);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
