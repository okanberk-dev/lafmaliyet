// Kafenin adı yalnız kafenin ve işletme genelinin metninde (docs/DIL.md › Panelin adı): modelin istemleri (fatura okuma, ürün
// eşleştirme, panel asistanı, fotoğraf okuma), kasa açılışı e-postası, tedarikçiye giden ekstre ve muhasebe paketi mağazada ve
// yurt dışı şubesinde kafeyi anmaz. İki kafede ve işletme genelinde metin bayt bayt aynıdır: SHA-256'lar değişiklikten önceki
// hâlden. Claude bağlantısının metinleri değişmez: bağlanabilen yalnız işletmenin bütününü gören yöneticidir.
// Çalıştırma: npx tsx --test tests/isletme-adi-metinlerde.test.ts

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { baglandiMail, serbestMail } from "../src/lib/asilpos/kasa-acilis-mail";
import { ALL_BRANCHES, kumeKapsami } from "../src/lib/branches";
import { statementText } from "../src/lib/cari/statement";
import type { Dil } from "../src/lib/dil";
import { INVOICE_SYSTEM, invoiceSystem } from "../src/lib/invoice-reading";
import { kapsamMarkasi } from "../src/lib/kapsam-markasi";
import { buildPackageWorkbook, packageFileName, type PackageData } from "../src/lib/muhasebe/paket";
import { ANA_PARA_BICIMI } from "../src/lib/para";
import { SYSTEM, systemFor } from "../src/lib/photo-read/prompts";
import { MATCH_INSTRUCTIONS, matchSystemPrompt } from "../src/lib/product-match-ai";
import { MANAGER_PROMPT, sistemIstemi, SYSTEM_PROMPT } from "../src/server/ai/assistant/prompt";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const kaynak = (f: string) => readFileSync(join(__dirname, "..", f), "utf8");
/** Kafenin adı ve "İstanbul'da bir kafe" */
const KAFE = /affogato|café in Istanbul|kafesinin/i;

const SUBELER = [
  { id: "tuzla", country: "TR", businessType: "kafe" },
  { id: "marina", country: "TR", businessType: "kafe" },
  { id: "izmir", country: "TR", businessType: "perakende" },
  { id: "nairobi", country: "KE", businessType: "perakende" },
];

test("kapsamın markası: şubede o şubenin, işletme genelinde kafelerin, sınırlı yöneticinin kümesinde hepsi mağazaysa panelin", () => {
  const m = (scope: string) => kapsamMarkasi(scope, SUBELER);
  assert.deepEqual(["tuzla", "marina", "izmir", "nairobi", ALL_BRANCHES, "kapanmis"].map(m), ["laffogato", "laffogato", "asil", "asil", "laffogato", "laffogato"]);
  assert.deepEqual([m(kumeKapsami(["izmir", "nairobi"], false)), m(kumeKapsami(["izmir", "tuzla"], false))], ["asil", "laffogato"]);
});

test("fatura okuma istemi: kafede bayt bayt aynı, mağazada kafenin adı yok; markadan başka şeye göre değişmez", () => {
  assert.equal(sha(INVOICE_SYSTEM), "9eb7ce37ad65d6457c06bc14816760a70d9754cb53d734b13a236c281d422aa9");
  assert.equal(invoiceSystem("laffogato"), INVOICE_SYSTEM);
  const asil = invoiceSystem("asil");
  assert.doesNotMatch(asil, KAFE);
  // Kurallar aynı: yalnız ilk paragraf
  assert.equal(asil.slice(asil.indexOf("\n\nRules:")), INVOICE_SYSTEM.slice(INVOICE_SYSTEM.indexOf("\n\nRules:")));
  assert.match(kaynak("src/server/invoice-reading/read.ts"), /system: invoiceSystem\(await faturaMarkasi\(/);
});

test("ürün eşleştirme istemi: kafede bayt bayt aynı, mağazada kafenin adı yok ve önbellek öneki sabit", () => {
  assert.equal(sha(MATCH_INSTRUCTIONS), "a491f95965cda4adf936fd67ea551bf797317f916802778aaf729f1a92476a67");
  assert.equal(matchSystemPrompt([], [], "laffogato"), matchSystemPrompt([], []));
  assert.ok(matchSystemPrompt([], []).startsWith(MATCH_INSTRUCTIONS));
  const asil = matchSystemPrompt([], [], "asil");
  assert.doesNotMatch(asil, KAFE);
  assert.match(asil, /KRP END KONTY/, "kurallar yerinde");
  assert.equal(asil, matchSystemPrompt([], [], "asil"));
});

test("asistanın istemi: kafede ve işletme genelinde bayt bayt aynı, mağaza müdüründe kafenin adı ve adresi yok", () => {
  const eski: Record<string, string> = {
    "admin.tr": "c307e85d52a99e113bdb1a3a917afa19cadfc1668153a38a943813ff147d4eea",
    "admin.en": "41b522d91be80e806e7a069371e0f9266c561bd437c73c75ea6057f62ca85899",
    "manager.tr": "baa87abd09c09587a944429b66ceee959da913c642edb5b147a1c66ac89df541",
    "manager.en": "d7588eb4998ffb3ad879205cecffb14e735fd75487cec08bdebfb0333d5776e4",
  };
  for (const rol of ["admin", "manager"] as const)
    for (const dil of ["tr", "en"] as Dil[]) {
      assert.equal(sha(sistemIstemi(rol, dil)), eski[`${rol}.${dil}`], `${rol} ${dil}`);
      assert.equal(sistemIstemi(rol, dil, "laffogato"), sistemIstemi(rol, dil));
    }
  assert.deepEqual([sistemIstemi("admin", "tr"), sistemIstemi("manager", "tr")], [SYSTEM_PROMPT, MANAGER_PROMPT]);
  for (const dil of ["tr", "en"] as Dil[]) {
    const mudur = sistemIstemi("manager", dil, "asil");
    // Ekran listesinin arama sözcükleri dışında (siteye bağlı ekranların "laffogato.net"i: menünün sabit listesi)
    const yonerge = mudur.slice(0, mudur.indexOf("\n# Ekranlar"));
    assert.doesNotMatch(yonerge, KAFE, dil);
    assert.doesNotMatch(yonerge, /kafe işletmesi/, dil);
    // Başı ve tek kuralı dışında aynı satırlar
    const satir = (s: string) => s.split("\n");
    const farkli = satir(mudur).filter((l, i) => l !== satir(sistemIstemi("manager", dil))[i]);
    assert.equal(farkli.length, 2, `${dil}: ${farkli.join("\n")}`);
  }
  assert.match(kaynak("src/server/ai/assistant/service.ts"), /sistemIstemi\(manager \? "manager" : "admin", dil, hesapMarkasiOf\(branch\.branches, \{ branchId: me\?\.branchId \}\)\)/);
});

test("fotoğraf okuma istemi: kafede bayt bayt aynı, mağazada kafenin adı yok; gerisi aynı satırlar", () => {
  assert.equal(systemFor(ANA_PARA_BICIMI, "laffogato"), SYSTEM);
  const asil = systemFor(ANA_PARA_BICIMI, "asil");
  assert.doesNotMatch(asil, KAFE);
  assert.deepEqual(asil.split("\n").slice(1), SYSTEM.split("\n").slice(1));
  // Okuyan iki yol da şubenin markasını verir
  for (const f of ["src/server/photo-read/read.ts", "src/server/photo-read/asilpos.ts"]) assert.doesNotMatch(kaynak(f), /systemFor\([a-z]+\)/, f);
});

test("kasa açılışı e-postası: kafenin kasasında bayt bayt aynı, mağazanınkinde kafenin adı ve logosu yok (iki dilde)", () => {
  const k = { sube: "Tuzla", kim: "yonetici@ornek.com", zaman: "28 Aralık 2026 10:00", kasa: "kasa-1" };
  const hepsi = (x: { subject: string; html: string; text: string }) => [x.subject, x.html, x.text].join("\u0000");
  const eski = {
    "bagla.tr": "60f5fea39b8aa8f1ba046ab33a89cb36cebe52d1c3b4b80eb66e84b9ef19b72d",
    "bagla.en": "ac1b1107e587ab1f1319a73dcb301b5b3d7c799f5d91bf60645e5dfb2e0d7c84",
    "birak.tr": "08bc4994dcbaefd06c1b10ce87af997bca19515cd90db1de4f334b07443bd054",
    "birak.en": "e2cc6c7a1659739d5f1a65deb3ddf34a3406deba932dea141f6281294ee80e8d",
  };
  for (const dil of ["tr", "en"] as const) {
    assert.equal(sha(hepsi(baglandiMail(k, dil))), eski[`bagla.${dil}`]);
    assert.equal(sha(hepsi(serbestMail(k, dil))), eski[`birak.${dil}`]);
    assert.equal(hepsi(serbestMail({ ...k, marka: "laffogato" }, dil)), hepsi(serbestMail(k, dil)));
    for (const x of [baglandiMail({ ...k, sube: "Nairobi", marka: "asil" }, dil), serbestMail({ ...k, sube: "Nairobi", marka: "asil" }, dil)]) {
      assert.doesNotMatch(hepsi(x), /affogato/i, dil);
      assert.ok(x.html.includes(dil === "tr" ? "Bu e-posta Asil yönetim panelinden gönderildi." : "This email was sent from the Asil admin panel."), dil);
    }
  }
});

test("ekstre metni: firmanın hesabında bugünkü imza, yalnız mağazanın kayıtlarını gösteren ekranda mağazanın adı", () => {
  const st = { opening: 0, rows: [], closing: 0 };
  const o = { from: "2026-10-01", to: "2026-10-31" };
  assert.ok(statementText("Örnek Gıda", st, o).endsWith("\nL'Affogato"));
  const magaza = statementText("Örnek Gıda", st, o, "Örnek Ev");
  assert.ok(magaza.endsWith("\nÖrnek Ev"));
  assert.doesNotMatch(magaza, KAFE);
});

const PAKET: PackageData = { month: "2026-10", scope: "Tuzla", createdAt: new Date("2026-11-01T06:00:00.000Z"), closed: null, invoices: [], expenses: [], cash: [], vat: [], fixed: [] };

test("muhasebe paketi: kafede ve işletme genelinde bugünkü başlık, mağazanın paketinde panelin adı", () => {
  const kafe = buildPackageWorkbook(PAKET);
  assert.equal(kafe.creator, "L'Affogato Panel");
  assert.equal(kafe.getWorksheet("Özet")!.getCell("A1").value, "L'Affogato · Muhasebe paketi · Ekim 2026");
  assert.equal(kafe.getWorksheet("Özet")!.headerFooter.oddHeader, "&L&BL'Affogato&B&CÖzet&REkim 2026");
  assert.equal(packageFileName("2026-10", "tuzla", "laffogato"), packageFileName("2026-10", "tuzla"));
  const magaza = buildPackageWorkbook({ ...PAKET, scope: "İzmir Mağaza", branchFile: true, marka: "asil" });
  assert.equal(magaza.creator, "Asil yönetim paneli");
  assert.equal(magaza.getWorksheet("Özet")!.getCell("A1").value, "Asil yönetim paneli · Muhasebe paketi · Ekim 2026");
  for (const ws of magaza.worksheets) {
    assert.doesNotMatch(ws.headerFooter.oddHeader ?? "", /affogato/i, ws.name);
    ws.eachRow((r) => r.eachCell((c) => assert.doesNotMatch(String(c.value ?? ""), /affogato/i, `${ws.name} ${c.address}`)));
  }
  assert.equal(packageFileName("2026-10", "izmir", "asil"), "asil-panel-muhasebe-2026-10-izmir.xlsx");
});

test("Claude bağlantısı yalnız işletmenin bütününü gören yöneticinin: metinleri işletmenin adıyla kalır", () => {
  // Bağlantıyı kuran ekran müdürü, personeli ve şubelerle sınırlı yöneticiyi reddeder; koşul kalkarsa bu metinler de markaya bağlanmalı
  assert.match(kaynak("src/app/baglan/page.tsx"), /if \(me\.role !== "admin" \|\| kapsamliMi\(me\)\) \{/);
  assert.match(kaynak("src/server/mcp/server.ts"), /"L'Affogato kafe yönetim panelinin verileri \(salt okunur\)\. Cevapları Türkçe ver\."/);
});
