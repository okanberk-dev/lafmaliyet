// Adresteki parça (src/lib/adres-parcasi.ts): Next sayfaya parçayı kodlanmış verir ("marina%20s%C3%BCt"). Olduğu gibi yeniden
// kodlanınca "%2520" olur, düğme "Sayfa bulunamadı"ya götürürdü (yabancı para birimli şubede tedarikçi sayfasının şube
// düğmeleri). Önce çözülür, sonra kodlanır.
//
// Çalıştırma: npx tsx --test tests/adres-parcasi.test.ts

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { adresParcasi } from "../src/lib/adres-parcasi";

const require = createRequire(import.meta.url);
const so = require.resolve("server-only");
require.cache[so] = { id: so, filename: so, loaded: true, exports: {} } as unknown as NodeJS.Module;

test("parça bir kez çözülür; çözülmüş gelen parça ve bozuk % dizisi olduğu gibi kalır, hata atılmaz", () => {
  assert.equal(adresParcasi("marina%20s%C3%BCt%20a%C5%9F"), "marina süt aş");
  assert.equal(adresParcasi("marina-sut-as"), "marina-sut-as");
  assert.equal(adresParcasi("marina süt aş"), "marina süt aş");
  assert.equal(adresParcasi("%2520"), "%20", "bir kez");
  for (const bozuk of ["%", "%E0%A4%A", "%zz", "yüzde 5%"]) assert.equal(adresParcasi(bozuk), bozuk);
});

test("sayfanın kendi adresi: çözülüp kodlanan parça gelen parçadır, iki kez kodlanmaz", () => {
  for (const p of ["marina%20s%C3%BCt%20a%C5%9F", "marina-sut-as", "12", "a%2Fb%3Fc"]) assert.equal(encodeURIComponent(adresParcasi(p)), p);
  assert.equal(encodeURIComponent(adresParcasi("marina süt aş")), "marina%20s%C3%BCt%20a%C5%9F");
});

test("kapalı ekranın şube düğmeleri sayfanın çalışan adresine ?sube= ekler", async () => {
  const { FeatureOff } = await import("../src/components/panel/feature-off");
  const path = `/panel/tedarikciler/${encodeURIComponent(adresParcasi("marina%20s%C3%BCt%20a%C5%9F"))}`;
  const html = renderToStaticMarkup(
    createElement(FeatureOff, { title: "Kapalı", path, on: [{ id: "tuzla", name: "Tuzla", currency: "TRY", country: "TR", businessType: "kafe" }], locked: false, admin: true }),
  );
  assert.match(html, /href="\/panel\/tedarikciler\/marina%20s%C3%BCt%20a%C5%9F\?sube=tuzla"/);
  assert.doesNotMatch(html, /%25/);
});

test("[parça] sayfaları kendi parçasını çözmeden yeniden kodlamaz", () => {
  const sayfalar = (readdirSync("src/app", { recursive: true }) as string[]).filter((f) => /\[[^\]]+\].*\.tsx$/.test(f));
  assert.ok(sayfalar.some((f) => f.endsWith("tedarikciler/[cari]/page.tsx")) && sayfalar.length > 10);
  for (const f of sayfalar) {
    const metin = readFileSync(`src/app/${f}`, "utf8");
    // Parçanın sayfadaki adları: `const { id } = await params`, `const [k, { id }] = await Promise.all([…, params])`
    const adlar = [...metin.matchAll(/\{\s*(\w+)\s*\}\]?\s*=\s*await (?:params|Promise\.all\(\[[^\]]*params)/g)].map((m) => m[1]);
    for (const m of metin.matchAll(/encodeURIComponent\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g)) {
      assert.ok(!adlar.includes(m[1].trim()) && !/^\(await params\)/.test(m[1].trim()), `${f}: ${m[0]} parçayı iki kez kodlar; adresParcasi ile çözün`);
    }
  }
});
