/**
 * Mağazanın açılışından önceki panel adımları, gerçek tarayıcıda (docs/ASILPOS.md › Geçiş günü, Durum ve onarım;
 * docs/MAGAZA-STOK.md › Telefonun okutma ucu, docs/KASA-RAPORU.md › Ülkeye bağlı alanlar). Kenya mağazası, telefon ve masaüstü genişliği:
 *
 * 1. Geçiş günü: kasası kurulu mağazanın günü girilmemişken konsolun Genel durum'unda satır var, şubenin konsol sayfasına
 *    götürür; mağazanın Satışlar'ındaki düğme de (kapalı Ayarlar'ın üstünden) oraya çıkar; gün girilince satır kalkar.
 * 2. Reddedilen gün sonu: zilde görünür, mağaza seçiliyken de açılan şube sayfasına götürür (ret ve günler orada, tutar
 *    yok); mağaza müdürünün zilinde tek satır, nedensiz.
 * 3. Stok koduyla sayım: barkodu olmayan ürün stok kodu yazılarak sayılır, adıyla görünür; bilinmeyen kod adı olmadan kalır.
 * 4. Kasa raporu: formda yazarkasa ve fiş fotoğrafı yok, M-Pesa payı kendi alanında; kaydedilince günün satırı ve ay
 *    kutusu M-Pesa'yı ayrı yazar.
 *
 *   dropdb --if-exists lm_acilis_e2e && createdb lm_acilis_e2e
 *   DATABASE_URL=postgres://localhost/lm_acilis_e2e npx tsx scripts/predeploy.ts
 *   npx next build
 *   NODE_PATH=<playwright'ın node_modules'ü> E2E_DATABASE_URL=postgres://localhost/lm_acilis_e2e npx tsx scripts/magaza-acilis-e2e.ts
 *
 * Seçenekler (ortam): E2E_PORT (3957), E2E_KANAL (chrome: kurulu Chrome), E2E_EKRAN (ekran görüntülerinin klasörü).
 */

import { randomBytes } from "node:crypto";
import { join } from "node:path";

import postgres from "postgres";

import { SUBE_AYAR_GRUBU } from "../src/lib/asilpos/eski-adlar";
import { stateKeysOf } from "../src/lib/asilpos/status";
import { BRANCH_COOKIE } from "../src/lib/branches";

import { durul, girisYap, hazirla, MAGAZA, MAGAZA_ADI, magazaHazirla, sunucuAc, sunucuKapat, tarayiciAc, type Kisi, type Sayfa } from "./dil-e2e-ortak";
import { isLocalDbUrl } from "./test-db";

const DB_URL = process.env.E2E_DATABASE_URL?.trim() ?? "";
const PORT = Number(process.env.E2E_PORT ?? 3957);
const BASE = `http://localhost:${PORT}`;
const EKRAN = process.env.E2E_EKRAN?.trim() || null;
const TELEFON = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "tr-TR" };
const MASAUSTU = { viewport: { width: 1280, height: 900 }, locale: "tr-TR" };

let adim = 0;
const hatalar: string[] = [];
function denetle(kosul: unknown, metin: string): void {
  adim++;
  console.log(`  ${kosul ? "✓" : "✗"} ${metin}`);
  if (!kosul) hatalar.push(metin);
}

const gun = (fark: number) => new Date(Date.now() + 3 * 3_600_000 - fark * 86_400_000).toISOString().slice(0, 10);
const metni = (s: Sayfa) => s.evaluate<string>("document.body.innerText");
const git = async (s: Sayfa, yol: string) => {
  await s.goto(`${BASE}${yol}`, { waitUntil: "networkidle" }).catch(() => {});
  await durul(s);
};
const resim = async (s: Sayfa, ad: string) => {
  if (EKRAN) await s.screenshot({ path: join(EKRAN, `${ad}.png`), fullPage: true });
};
const tasma = async (s: Sayfa, ad: string) => {
  const [sw, cw] = await s.evaluate<[number, number]>("[document.documentElement.scrollWidth, document.documentElement.clientWidth]");
  denetle(sw <= cw, `${ad}: yatay taşma yok (${sw} / ${cw})`);
};
/** Zil açılır, satırları okunur (adres ve metin) */
const zil = async (s: Sayfa) => {
  await s.evaluate("void [...document.querySelectorAll('button[aria-haspopup]')].find((e) => e.getClientRects().length && /bildirim|notification/i.test(e.getAttribute('aria-label') ?? ''))?.click()");
  await new Promise((r) => setTimeout(r, 2_500));
  return s.evaluate<{ href: string; metin: string }[]>("[...document.querySelectorAll('a[href]')].filter((e) => e.getClientRects().length).map((e) => ({ href: e.getAttribute('href'), metin: e.innerText }))");
};

async function main() {
  if (!isLocalDbUrl(DB_URL)) {
    console.error("E2E_DATABASE_URL bu bilgisayardaki, göçleri uygulanmış bir Postgres olmalı: deneme şube ve kişi yazar.");
    process.exit(2);
  }
  const sql = postgres(DB_URL, { max: 2, onnotice: () => {} });
  const parola = randomBytes(18).toString("base64url");
  const kafe = await hazirla(sql, parola);
  const k = await magazaHazirla(sql, parola);
  const durumAnahtari = stateKeysOf(MAGAZA).write;
  const kasaAnahtari = `asilpos.kasa:${MAGAZA}`;
  await sql`DELETE FROM branch_settings WHERE branch_id = ${MAGAZA}`;
  await sql`DELETE FROM pos_day_reports WHERE branch_id = ${MAGAZA}`;
  await sql`DELETE FROM cash_reports WHERE branch_id = ${MAGAZA}`;
  await sql`UPDATE branches SET features = array_append(array_remove(features, 'mobilpara'), 'mobilpara') WHERE id = ${MAGAZA}`;
  await sql`DELETE FROM integration_state WHERE key IN (${durumAnahtari}, ${kasaAnahtari})`;
  const kurulum = { durum: "kurulu", kimlik: "KASA-e2e-acilis", surum: "1.0.0", at: new Date(Date.now() - 86_400_000).toISOString(), by: "Owner E2E", yol: "acilis" };
  await sql`INSERT INTO integration_state (key, value) VALUES (${kasaAnahtari}, ${sql.json(kurulum)})`;
  const [{ id: kodlu }] = await sql<{ id: number }[]>`
    INSERT INTO perakende_urunler (branch_id, ad, sku, satis_birimi, fiyat) VALUES (${MAGAZA}, 'Glass Vase Tall', 'GV-100', 'adet', 249000) RETURNING id`;

  // Tarayıcı önce: açılmazsa arkada koşan sunucu kalmaz
  const tarayici = await tarayiciAc();
  const sunucu = await sunucuAc(process.cwd(), PORT, DB_URL, randomBytes(32).toString("hex"));
  const ac = async (kisi: Kisi, o: Record<string, unknown>, sube: string | null = null) => {
    const b = await tarayici.newContext(o);
    const s = await b.newPage();
    s.on("pageerror", (e) => denetle(false, `sayfa hatası (${kisi.ad}, ${s.url()}): ${e.message.slice(0, 200)}`));
    await s.goto(`${BASE}/giris`, { waitUntil: "networkidle" });
    await girisYap(s, kisi.eposta, parola);
    if (sube) await b.addCookies([{ name: BRANCH_COOKIE, value: sube, url: BASE, sameSite: "Lax" }]);
    return { b, s };
  };
  try {
    console.log("1. Geçiş günü");
    const konsolBaglami = await tarayici.newContext(TELEFON);
    const konsol = await konsolBaglami.newPage();
    await konsol.goto(`${BASE}/yonetim/giris`, { waitUntil: "networkidle" });
    await girisYap(konsol, kafe.asil.eposta, parola);
    const satir = `${MAGAZA_ADI} şubesinin geçiş günü girilmedi`;
    await git(konsol, "/yonetim");
    denetle((await metni(konsol)).includes(satir), "Genel durum'da geçiş günü satırı");
    const kayitlar = await konsol.evaluate<{ metin: string; href: string }[]>(
      `[...document.querySelectorAll("li, article, div")].map((e) => ({ metin: e.innerText ?? "", href: e.querySelector("a[href*='${MAGAZA}']")?.getAttribute("href") ?? "" }))`,
    );
    const hedef = kayitlar.filter((x) => x.href && x.metin.includes(satir)).at(-1)?.href;
    denetle(!!hedef?.includes("/yonetim/") && hedef.includes(MAGAZA), `satır şubenin konsol sayfasına götürür (${hedef})`);
    await tasma(konsol, "Genel durum");
    await resim(konsol, "1-genel-durum");
    const yonetici = await ac(kafe.asil, MASAUSTU, MAGAZA);
    await git(yonetici.s, "/panel/satislar");
    denetle(await yonetici.s.evaluate<boolean>(`!!document.querySelector("main a[href*='/yonetim/'][href*='${MAGAZA}']")`), "mağazanın Satışlar'ında asıl yöneticiye geçiş gününün konsol düğmesi");
    await git(yonetici.s, "/panel/ayarlar");
    const dugme = await yonetici.s.evaluate<string[]>(`[...document.querySelectorAll("main a[href]")].map((e) => e.getAttribute("href")).filter((h) => h.includes("/yonetim/") && h.includes("${MAGAZA}"))`);
    denetle(dugme.length > 0, "Ayarlar bu şubede kapalı; üstünde konsola götüren düğme");
    await resim(yonetici.s, "1-ayarlar");
    await sql`INSERT INTO branch_settings (branch_id, grp, value) VALUES (${MAGAZA}, ${SUBE_AYAR_GRUBU}, ${sql.json({ switchDay: gun(2) })})`;
    await git(konsol, "/yonetim");
    denetle(!(await metni(konsol)).includes(satir), "gün girilince satır kalkar");
    await konsolBaglami.close();

    console.log("2. Reddedilen gün sonu");
    const dun = gun(1);
    const ret = { at: new Date().toISOString(), status: 400, error: "invalid", date: dun, field: "z", zNo: null, sentZNo: null, clearedAt: null };
    await sql`INSERT INTO integration_state (key, value) VALUES (${durumAnahtari}, ${sql.json({ lastError: ret, rejections: { [dun]: ret } })})`;
    await git(yonetici.s, "/panel");
    const satirlar = (await zil(yonetici.s)).filter((x) => /gün sonu alınamadı/.test(x.metin));
    denetle(satirlar.length === 1 && satirlar[0].href === `/panel/subeler/${MAGAZA}#asilpos`, `yöneticinin zili şubenin sayfasına götürür (${satirlar.map((x) => x.href).join(", ")})`);
    await git(yonetici.s, `/panel/subeler/${MAGAZA}`);
    const kart = await yonetici.s.evaluate<string>("document.getElementById('asilpos')?.innerText ?? ''");
    denetle(/reddedildi/.test(kart), "şubenin AsilPOS kartında ret");
    denetle(kart.length > 0 && !/₺/.test(kart), "kartta lira yok");
    await tasma(yonetici.s, "şube sayfası");
    await resim(yonetici.s, "2-sube-sayfasi");
    await yonetici.b.close();
    const mudur = await ac(k.keMudur, TELEFON);
    await git(mudur.s, "/panel/bugun");
    const mudurun = (await zil(mudur.s)).filter((x) => /end of day was not accepted/.test(x.metin));
    denetle(mudurun.length === 1 && mudurun[0].href === "/panel/kasa", "müdürün zilinde tek satır, kasa raporuna götürür");
    denetle(!mudurun.some((x) => /invalid|400|Z \d/.test(x.metin)), "müdürün satırında neden yok");
    await resim(mudur.s, "2-mudur-zil");
    await mudur.b.close();

    console.log("3. Stok koduyla sayım");
    const [{ id: sayim }] = await sql<{ id: number }[]>`SELECT id FROM magaza_stok_belgeleri WHERE branch_id = ${MAGAZA} AND tur = 'sayim' AND durum = 'sayiliyor' ORDER BY id LIMIT 1`;
    const personel = await ac(k.kePersonel, TELEFON);
    await git(personel.s, `/panel/magaza/sayim/${sayim}`);
    denetle((await metni(personel.s)).includes("For an item without a barcode, type its stock code"), "kutunun altında stok kodu ipucu");
    const KUTU = "main input[enterkeyhint='go']";
    for (const kod of ["gv-100", "GV-100", "ZZ-999"]) {
      await personel.s.fill(KUTU, kod);
      await personel.s.evaluate(`document.querySelector("${KUTU}").focus()`);
      await personel.s.keyboard.press("Enter");
      await new Promise((r) => setTimeout(r, 1_500));
    }
    const ekran = await metni(personel.s);
    denetle(ekran.includes("Glass Vase Tall"), "ürün adıyla görünür");
    denetle(ekran.includes("ZZ-999"), "bilinmeyen kod olduğu gibi görünür");
    let yazilan: { urun_id: number | null; n: number }[] = [];
    for (let i = 0; i < 20 && yazilan.length < 2; i++) {
      yazilan = await sql<{ urun_id: number | null; n: number }[]>`
        SELECT urun_id, count(*)::int AS n FROM magaza_stok_okutmalari WHERE belge_id = ${sayim} AND (urun_id = ${kodlu} OR urun_id IS NULL) GROUP BY urun_id`;
      await new Promise((r) => setTimeout(r, 500));
    }
    denetle(yazilan.find((x) => x.urun_id === kodlu)?.n === 2, "iki okutma da stok kodlu ürüne yazıldı");
    denetle(yazilan.find((x) => x.urun_id === null)?.n === 1, "bilinmeyen kod ürüne bağlanmadı");
    await tasma(personel.s, "sayım ekranı");
    await resim(personel.s, "3-sayim");
    await personel.b.close();

    console.log("4. Kasa raporu ve mobil para");
    const kasaci = await ac(k.keMudur, TELEFON);
    await git(kasaci.s, `/panel/kasa?gun=${dun}`);
    const form = await metni(kasaci.s);
    denetle(!/yazarkasa/i.test(form), "formda yazarkasa yok");
    denetle(!(await kasaci.s.evaluate<boolean>("!!document.querySelector(\"main [id$='-photos']\")")), "fiş fotoğrafı kartı yok");
    await tasma(kasaci.s, "kasa formu");
    await resim(kasaci.s, "4-kasa-formu");
    await kasaci.s.evaluate("void [...document.querySelectorAll('main button')].find((e) => e.innerText.includes('Diğer ödemeler ve Z ayrıntısı'))?.click()");
    await new Promise((r) => setTimeout(r, 500));
    const degerler = { zTotal: "10000", cash: "3000", card: "2000", other: "5000", mobileMoney: "4000", openingCash: "500", countedCash: "3500" };
    for (const [ad, deger] of Object.entries(degerler)) await kasaci.s.fill(`main [id$='k-${ad}']`, deger);
    await kasaci.s.click("main button:has-text('Raporu gönder')");
    let rapor: { other: number; mobile_money: number | null }[] = [];
    for (let i = 0; i < 60 && !rapor.length; i++) {
      rapor = await sql<{ other: number; mobile_money: number | null }[]>`SELECT other, mobile_money FROM cash_reports WHERE branch_id = ${MAGAZA} AND date = ${dun}`;
      if (!rapor.length) await new Promise((r) => setTimeout(r, 250));
    }
    denetle(rapor[0]?.other === 5_000 && rapor[0]?.mobile_money === 4_000, `rapor M-Pesa payıyla kaydedildi (${JSON.stringify(rapor[0] ?? null)})`);
    if (!rapor.length) await resim(kasaci.s, "4-kasa-hata");
    await git(kasaci.s, `/panel/kasa?ay=${dun.slice(0, 7)}`);
    const gunler = (await metni(kasaci.s)).replace(/\u00a0/g, " ");
    denetle((gunler.match(/M-Pesa 4\.000 KES/g) ?? []).length >= 2, "ay kutusunda ve günün satırında M-Pesa ayrı");
    await tasma(kasaci.s, "günden güne");
    await resim(kasaci.s, "4-gunden-gune");
    await kasaci.b.close();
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
