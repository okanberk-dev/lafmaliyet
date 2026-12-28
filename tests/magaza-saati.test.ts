// Mağaza ekranlarındaki anlar şubenin saat dilimiyle yazılır, sunucununkiyle değil (docs/MAGAZA-STOK.md › Mağazanın saati;
// src/components/magaza/zaman.tsx): canlı sunucu UTC'de çalışır, gece yarısından sonraki sayım bir önceki günün tarihiyle
// görünürdü. Dilim `DilKoku`'dan gelir; onu vermeyen mağaza sayfası ve dilimsiz biçimlenen an burada düşer.
// Çalıştırma: npx tsx --test tests/magaza-saati.test.ts

process.env.TZ = "UTC";

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { DilSaglayici } from "../src/components/dil/dil-saglayici";
import { Zaman } from "../src/components/magaza/zaman";

const kok = join(__dirname, "..");
const dosyalar = (yol: string): string[] => readdirSync(join(kok, yol), { withFileTypes: true, recursive: true }).filter((x) => x.isFile() && /\.tsx?$/.test(x.name)).map((x) => join(x.parentPath, x.name));

const yaz = (saatDilimi: string | undefined, ek: Partial<ComponentProps<typeof Zaman>> = {}) => {
  const zaman = createElement(Zaman, { iso: "2026-12-26T21:36:00.000Z", yerel: "tr-TR", ...ek });
  const html = renderToStaticMarkup(createElement(DilSaglayici, { dil: "tr", saatDilimi } as ComponentProps<typeof DilSaglayici>, zaman));
  // Etiketlerin arasındaki yazı
  return (html.match(/>[^<]+/g) ?? []).map((x) => x.slice(1)).join("");
};

test("an, şubenin saat dilimiyle yazılır: UTC sunucuda gece yarısından sonraki sayım ertesi günündür", () => {
  assert.equal(yaz("Europe/Istanbul"), "27 Ara 00:36");
  assert.equal(yaz("Europe/London", { yerel: "en-GB" }), "26 Dec, 21:36");
  assert.equal(yaz("Europe/Istanbul", { saatli: false }), "27 Ara 2026");
  assert.equal(yaz("Europe/Istanbul", { iso: "bozuk" }), "");
});

test("her mağaza sayfası şubenin saat dilimini verir", () => {
  const eksik: string[] = [];
  for (const yol of dosyalar("src/app/panel/magaza")) for (const x of readFileSync(yol, "utf8").match(/<DilKoku\b[^>]*>/g) ?? []) if (!/ saatDilimi=\{/.test(x)) eksik.push(`${yol.slice(kok.length + 1)}: ${x}`);
  assert.deepEqual(eksik, []);
});

test("mağaza ekranlarında tarih ve saat dilimsiz biçimlenmez", () => {
  const kotu: string[] = [];
  for (const yol of [...dosyalar("src/components/magaza"), ...dosyalar("src/app/panel/magaza")])
    for (const x of readFileSync(yol, "utf8").matchAll(/\.toLocale(?:Date|Time)String\([^;]*|\.toLocaleString\([^;]*?(?:day|hour):[^;]*/g)) if (!/timeZone/.test(x[0])) kotu.push(`${yol.slice(kok.length + 1)}: ${x[0].slice(0, 80)}`);
  assert.deepEqual(kotu, []);
});
