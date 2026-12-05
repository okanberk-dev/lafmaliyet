// Gün sonu e-postaları WhatsApp gün sonu metninin düzeninde ve sırasında (sahibin isteği, 5 Aralık 2026;
// docs/KASA-RAPORU.md › Gün sonu e-postaları). Elle kaydedilen kasa raporunun e-postası (src/server/notify/cash-report-template.ts)
// ve AsilPOS gün sonu e-postası (src/lib/asilpos/gun-sonu.ts renderDayEnd) gövdeyi WhatsApp metninin bölümlerinden
// (cashReportSections) kurar; WhatsApp'ta olmayan bilgi sonra gelir, hiçbir rakam kaybolmaz, konu ve tekillik anahtarı
// değişmez. Tuzla (Beko) ve Marina (Pavo) ayrı örneklerle (tests/helpers/gun-sonu-eposta-ornek.ts). Eski gövdeler
// tests/fixtures/gun-sonu-eposta-eski.golden.json'da: değişiklikten önceki şablonların aynı örneklerle ürettiği metin.
// Çalıştırma: npx tsx --test tests/gun-sonu-eposta-duzeni.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { SAMPLES, type BranchSample } from "./helpers/gun-sonu-eposta-ornek";
import { htmlText } from "./helpers/html-metin";

import { cashEmailKey, cashReportSections, cashReportText, whatsappText, type CashTextSection } from "../src/lib/cash-report";
import { cashSectionsText, sectionNames } from "../src/lib/cash-text-email";
import { renderDayEnd } from "../src/lib/asilpos/gun-sonu";
import { renderCashReport } from "../src/server/notify/cash-report-template";

const sp = (s: string) => s.replace(/[  ⁠]/g, " ");
const unesc = (s: string) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
/** E-postanın görünen metni (kabuğun <head>'i ve gizli önizleme dolgusu olmadan) */
const seen = (html: string) =>
  sp(unesc(htmlText(html.replace(/<head>[\s\S]*?<\/head>/, "").replace(/(?:&#847;&zwnj;&nbsp;)+/g, "")).replace(/&nbsp;/g, " ").replace(/&middot;/g, "·")))
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .join("\n");
/** HTML'in bölüm başlıkları sırasıyla (email-kit sectionTitle: başlık kendi <span>'ında) */
const htmlTitles = (html: string) => [...html.matchAll(/<span style="vertical-align:middle">([^<]+)<\/span><\/td>/g)].map((m) => sp(unesc(m[1])));
/** WhatsApp metninin başlıklı bölümleri (bölümün ilk satırı yıldızlı tek satır) sırasıyla; ilk bölüm başlık satırıdır */
const waTitles = (text: string) =>
  text
    .split("\n\n")
    .slice(1)
    .map((b) => /^\*([^*\n]+)\*$/.exec(b.split("\n")[0])?.[1])
    .filter((t): t is string => Boolean(t))
    .map(sp);
/** Metindeki tutarlar ("1.234,50 ₺") */
const amounts = (text: string) => [...new Set(sp(text).match(/\d{1,3}(?:\.\d{3})*(?:,\d+)? ₺/g) ?? [])];

type Old = Record<"tuzla" | "marina", Record<"cash" | "dayEnd", { subject: string; html: string; text: string }>>;
const OLD = JSON.parse(readFileSync(join(process.cwd(), "tests/fixtures/gun-sonu-eposta-eski.golden.json"), "utf8")) as Old;

/** Sunucunun AsilPOS gün sonu e-postasına verdiği rapor bölümleri (src/server/cash/report-email.ts reportTextSections) */
const reportSections = (s: BranchSample): CashTextSection[] =>
  cashReportSections(s.report, { waste: s.cashMeta.waste, branchName: s.branch.name, ...s.cashMeta, approval: undefined } as Parameters<typeof cashReportSections>[1], "admin");

const mails = (s: BranchSample) => {
  const sections = reportSections(s);
  return { sections, cash: renderCashReport(s.report, s.cashMeta), dayEnd: renderDayEnd({ ...s.dayEnd, sections }) };
};

for (const [name, s] of Object.entries(SAMPLES) as ["tuzla" | "marina", BranchSample][]) {
  const label = s.branch.name;

  test(`${label}: iki e-postanın bölüm sırası WhatsApp metninin sırası; ek bölümler sonda`, () => {
    const { sections, cash, dayEnd } = mails(s);
    const wa = whatsappText(s.report, { ...s.cashMeta, branchName: s.branch.name });
    const titles = waTitles(wa);
    assert.ok(titles.length >= 4, `WhatsApp bölümleri: ${titles.join(", ")}`);
    // Personelin WhatsApp metni ve yöneticinin e-posta bölümleri aynı başlıkları aynı sırayla taşır
    assert.deepEqual(waTitles(cashReportText(s.report, { ...s.cashMeta, branchName: s.branch.name }, "admin")), titles);
    assert.deepEqual(sectionNames(sections).filter((n) => n !== "Başlık" && n !== "Not"), titles);
    for (const [kind, m, extras] of [
      ["kasa raporu", cash, ["İkram ve ödenmez", "Yazarkasa cihazı", "laffogato.net (kasadan geçmez)"]],
      ["AsilPOS gün sonu", dayEnd, ["İkram ve ödenmez", "Kıyas (toplam satış)", "Cihazlar ve fotoğraf"]],
    ] as const) {
      // HTML: önce WhatsApp'ın başlıkları aynı sırayla, sonra şablonun ek bölümleri
      const h = htmlTitles(m.html);
      assert.deepEqual(h.slice(0, titles.length), titles, `${kind} HTML: ${h.join(" | ")}`);
      for (const e of extras) if (h.includes(e)) assert.ok(h.indexOf(e) >= titles.length, `${kind}: ${e} WhatsApp bölümlerinden sonra`);
      // Başlık satırı (rapor numarası ve şube) en üstte, not WhatsApp bölümlerinin sonunda (ek bölümlerden önce)
      const v = seen(m.html);
      const headLine = sp(wa.split("\n")[0]).replace(/\*/g, "");
      assert.ok(v.includes(headLine), `${kind}: başlık satırı "${headLine}"`);
      assert.ok(v.indexOf(headLine) < v.indexOf(titles[0]), `${kind}: başlık satırı bölümlerden önce`);
      const note = sp(s.report.note ?? "");
      const lineAt = (l: string) => v.indexOf(`\n${l}\n`);
      if (note) assert.ok(v.indexOf(note) > lineAt(titles[titles.length - 1]) && v.indexOf(note) < lineAt(h[titles.length] ?? "Panelde aç"), `${kind}: not WhatsApp'taki yerinde`);
      // Düz metin: WhatsApp metni (yöneticinin satırlarıyla, yıldızsız) başta, ek bölümler sonra
      assert.ok(m.text.startsWith(cashSectionsText(sections)), `${kind} düz metin WhatsApp bölümleriyle başlar:\n${m.text.slice(0, 400)}`);
      assert.deepEqual(waTitles(m.text), [], "düz metinde yıldız yok");
      assert.doesNotMatch(m.text, /\*/);
    }
    // Ek bölümler bugünkü başlıklarıyla ve içerikleriyle
    const t = sp(dayEnd.text);
    assert.match(t, /\nKıyas \(toplam satış\)\nDün \(/);
    assert.match(t, /\nCihazlar ve fotoğraf\nBanka POS: /);
  });

  test(`${label}: eski gövdede geçen her tutar yeni gövdede de geçiyor (HTML ve düz metin)`, () => {
    const now = mails(s);
    for (const kind of ["cash", "dayEnd"] as const) {
      const m = now[kind];
      const old = OLD[name][kind];
      for (const [part, before, after] of [
        ["HTML", old.html, seen(m.html)],
        ["düz metin", old.text, sp(m.text)],
      ] as const) {
        const lost = amounts(before).filter((a) => !after.includes(a));
        assert.deepEqual(lost, [], `${label} ${kind} ${part}: kaybolan tutar`);
      }
      // Yeni gövdenin tutarı eski gövdelerde ya da raporun yönetici metninde var: yeni rakam uydurulmadı (yalnız
      // WhatsApp metninin yöneticinin satırları geldi)
      const known = sp([OLD[name].cash.text, OLD[name].cash.html, old.text, old.html, cashReportText(s.report, { ...s.cashMeta, branchName: s.branch.name }, "admin")].join("\n"));
      const fresh = amounts(sp(m.text)).filter((a) => !known.includes(a));
      assert.deepEqual(fresh, [], `${label} ${kind}: yeni tutar`);
    }
  });

  test(`${label}: konu ve tekillik anahtarı aynı; aynı bilgi iki kez yazılmaz`, () => {
    const { cash, dayEnd } = mails(s);
    assert.equal(cash.subject, OLD[name].cash.subject);
    assert.equal(dayEnd.subject, OLD[name].dayEnd.subject);
    const t = sp(dayEnd.text);
    // Satış, Z no ve kasa WhatsApp bölümünde: ek bölümde yinelenmez
    assert.equal(t.match(/^Toplam satış/gm)?.length, 1, t);
    assert.doesNotMatch(t, /Z no · fiş|Kasa farkı:|Sayılan nakit:|Olması gereken nakit:/);
    // Ödeme dökümü ve ikram edilen WhatsApp'ta yok: ek bölümde kalır
    assert.match(t, /\nÖdemeler\n· /);
    assert.match(t, /\nİkram edilen: \d+ adet · menü değeri /);
    // Kasa raporu e-postası: hero ve kim · saat satırı yok, kasa sonucu WhatsApp'taki satırıyla bir kez
    const v = seen(cash.html);
    assert.equal(v.match(/EKSİK|Kasa tutuyor|FAZLA/g)?.length, 1, v);
    assert.doesNotMatch(v, /Olması gereken [\d.]+ ₺ · sayılan/);
  });
}

test("Tuzla ve Marina: cihaz ve veri farkı e-postalarda kendi yerinde", () => {
  const tuzla = mails(SAMPLES.tuzla);
  const marina = mails(SAMPLES.marina);
  // Tuzla: Beko (banka gün sonu AsilPOS'a gelmez), yemek kartı, kör sayımın uyarısı, fişsiz çıkış, açılış ↔ devir
  const td = sp(tuzla.dayEnd.text);
  assert.match(td, /Banka POS: boş · Banka POS: Beko yazarkasada AsilPOS'a banka gün sonu gelmez/);
  assert.match(td, /• Yemek kartı: 450 ₺/);
  assert.match(td, /· Pluxee \(4\): 450 ₺/);
  assert.doesNotMatch(td, /Pavo – AsilPOS/);
  const tc = seen(tuzla.cash.html);
  assert.match(tc, /Sayım kilitlendikten sonra değişti: 3\.725 ₺ → 3\.745 ₺/);
  assert.match(tc, /Yazarkasa cihazı\nBanka POS ve yazarkasa\nBeko · sicil BK4410/);
  assert.match(tc, /⚠️ Fişsiz çıkış: 100 ₺ \(kasadan çıkan satırlarından fazla\)/);
  assert.match(tc, /⚠️ Önceki devir 905 ₺ \(3 Aralık\): açılış 45 ₺ az/);
  assert.match(tc, /Panelde kayıtlı ikram/);
  // Marina: Pavo'nun batch'leri ve karşılaştırması, kartla bahşiş ve yazarkasadan geçmeyen kart, site satırı, onay
  const md = sp(marina.dayEnd.text);
  assert.match(md, /Banka POS: 8\.715 ₺ \(000310 540 ₺ \+ 000311 8\.175 ₺\)/);
  assert.match(md, /Pavo – AsilPOS kart karşılaştırması/);
  assert.match(md, /✅ Kart AsilPOS ile aynı \(AsilPOS kartla bahşiş \+ cari tahsilatı 75 ₺ ve yazarkasadan geçmeyen kart 110 ₺ düşüldü\)/);
  const mc = sp(marina.cash.text);
  assert.ok(mc.indexOf("Not: Kapanış notu") < mc.indexOf("Yönetici onayıyla düzeltildi"), "onay WhatsApp bölümlerinden sonra");
  assert.match(mc, /Online \(site \+ uygulama\): 1\.240 ₺/);
  assert.match(seen(marina.cash.html), /laffogato\.net \(kasadan geçmez\)\nOnline \(site \+ uygulama\)/);
});

test("rapor yokken (sayım yok) AsilPOS gün sonu e-postası da aynı düzende: başlık, Z, kasa; sonra ek bölümler", () => {
  for (const s of [SAMPLES.tuzla, SAMPLES.marina]) {
    const m = renderDayEnd({ ...s.dayEnd, values: null, report: "no-count", corrected: false, z: { ...s.dayEnd.z, countedCash: null, cashDiff: null } });
    const t = sp(m.text);
    assert.match(t, new RegExp(`^L'Affogato · Gün sonu kasa raporu KR-\\d{8} · ${s.branch.name}\\n`));
    assert.deepEqual(htmlTitles(m.html).slice(0, 2), ["AsilPOS gün sonu (Z)", "Kasa (nakit)"]);
    assert.match(t, /Sayılan: sayım yok\n⚠️ Sayım yok\n/);
    assert.doesNotMatch(t, /Sayılan: 0 ₺|EKSİK|Kasa tutuyor/);
    assert.ok(t.indexOf("Kasa (nakit)") < t.indexOf("Kasa raporu yazılmadı") && t.indexOf("Kasa raporu yazılmadı") < t.indexOf("Kıyas (toplam satış)"));
    assert.ok(m.subject.includes(" · sayım yok"), m.subject);
  }
});

test("WhatsApp metni bölümlerden ve değişmedi; tekillik anahtarları aynı yerde", () => {
  for (const s of [SAMPLES.tuzla, SAMPLES.marina]) {
    const meta = { ...s.cashMeta, branchName: s.branch.name };
    const joined = cashReportSections(s.report, meta, "staff")
      .map((x) => x.lines.join("\n"))
      .join("\n\n");
    assert.equal(whatsappText(s.report, meta), joined);
  }
  // Kasa raporu e-postası: cash-{rapor}-r{sürüm}; gün sonu e-postası: günün içerik özetiyle (sunucu)
  assert.equal(cashEmailKey({ id: 7, revision: 2 }), "cash-7-r2");
  const server = readFileSync("src/server/asilpos/gun-sonu.ts", "utf8");
  assert.match(server, /idempotencyKey: `\$\{RESEND_ONEKI\.gun\}\$\{branchId\}-\$\{date\}-\$\{day\.hash\}`/);
  assert.match(readFileSync("src/server/cash/report-email.ts", "utf8"), /idempotencyKey: o\.idempotencyKey \?\? cashEmailKey\(row\)/);
});
