// Asistan soranın dilinde yanıtlar (docs/ASISTAN.md › Yanıtın dili): Türkçe istem bugünküyle bayt bayt aynı, İngilizcede
// yalnız yazım satırları ve ekran adları değişir; bilgi tabanı, kurallar ve araçlar Türkçe kalır; dil başına sabit (önbellek).
// Çalıştırma: npx tsx --test tests/dil-asistan.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

import { MANAGER_PROMPT, sistemIstemi, SYSTEM_PROMPT } from "../src/server/ai/assistant/prompt";

const require = createRequire(import.meta.url);

test("Türkçe istem değişmedi: rolün istemi, yazım kuralları Türk biçiminde", () => {
  assert.equal(sistemIstemi("admin", "tr"), SYSTEM_PROMPT);
  assert.equal(sistemIstemi("manager", "tr"), MANAGER_PROMPT);
  assert.ok(
    SYSTEM_PROMPT.includes(
      "\n- Türkçe yaz. Kısa ve net ol: önce sonuç (bir iki cümle), gerekiyorsa kısa bir liste ya da küçük bir tablo. Girizgâh, tekrar ve uzun açıklama yok. Yanıt çoğunlukla telefonda okunur: kısa paragraflar, en çok 5–6 maddelik liste.\n- Tutarlar Türk biçiminde ve ₺ ile: 12.450,50 ₺; yüzdeler %12,5; tarihler 24 Kasım 2026 ya da 24.11.2026. Hangi dönemin ve hangi şubenin verisi olduğunu söyle.\n",
    ),
  );
  for (const p of [SYSTEM_PROMPT, MANAGER_PROMPT]) assert.doesNotMatch(p, /Write in English|Screen names in English/);
});

test("İngilizce istem: yanıt İngilizce, sayılar İngiliz yazımıyla, ekranların İngilizce adları; öteki kurallar aynı satırlar", () => {
  for (const [rol, taban] of [["admin", SYSTEM_PROMPT], ["manager", MANAGER_PROMPT]] as const) {
    const en = sistemIstemi(rol, "en");
    assert.match(en, /^- Write in English, whatever language the question, the tool results or these instructions are in\./m, rol);
    assert.doesNotMatch(en, /- Türkçe yaz\./, rol);
    assert.match(en, /24 November 2026 or 24\.11\.2026/, rol);
    // Yazım satırlarından başka hiçbir satır eksilmez: kurallar, araç seçimi ve ekran listesi Türkçe istemdeki gibi
    const satirlar = new Set(en.split("\n"));
    const eksik = taban.split("\n").filter((l) => !satirlar.has(l));
    assert.equal(eksik.length, 2, `${rol}: ${eksik.join("\n")}`);
    assert.equal(sistemIstemi(rol, "en"), en, "her istekte aynı");
    assert.doesNotMatch(en, /\b20\d\d-\d\d-\d\d\b/, "değişen bilgi yok");
  }
  const en = sistemIstemi("admin", "en");
  assert.match(en, /12,450\.50 ₺; percentages 12\.5%/);
  assert.match(en, /^- \/panel\/kasa: Cash report$/m);
  assert.match(en, /^- \/panel\/hatirlaticilar: Payments$/m);
  // Müdürün listesinde yöneticinin ekranı yok
  assert.doesNotMatch(sistemIstemi("manager", "en"), /^- \/panel\/(personel|gelir-gider|ayarlar)/m);
});

test("uç: istem soranın ekran dilinden (seçmeyende İngilizce mağazasının dili), rolünün istemi", async () => {
  const kaynak = readFileSync("src/server/ai/assistant/service.ts", "utf8");
  assert.match(kaynak, /const \[branch, dil\] = await Promise\.all\(\[ekranKapsami\(page\?\.branch\), istekDili\(\)\]\);/);
  assert.match(kaynak, /system: sinirli \? sinirliIstem\(dil\) : sistemIstemi\(manager \? "manager" : "admin", dil, hesapMarkasiOf\(/);
  const p = require.resolve("server-only");
  require.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
  const { istekDiliCoz } = await import("../src/lib/dil");
  const magaza = { evDili: "en", evKaynagi: "sube" } as const;
  assert.equal(istekDiliCoz({ locale: null, ...magaza } as never), "en", "İngilizce mağazanın müdürü");
  assert.equal(istekDiliCoz({ locale: null }), "tr");
  assert.equal(istekDiliCoz({ locale: "en", ...magaza } as never), "en");
  assert.equal(istekDiliCoz({ locale: "tr", ...magaza } as never), "tr");
});
