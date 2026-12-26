// Mağazada açılan ekranların yükleme görünümünde Türkçe söz yok (docs/DIL.md › Çizim kuralları): dış iskelet önceden çizilir,
// okuyanın dilini ve seçili şubeyi bilmez; dile bağlı başlık ancak istek anında, ikisi okununca çizilir.
//
// Test panelin bütün sayfalarını tarar: yurt dışı mağazasında yöneticiye açık her sayfanın en dış iskeleti (Suspense
// `fallback`'leri ve onların dışında hemen çizilenler) HTML'e çevrilir; yeni sayfa kendiliğinden kapsanır.
//
// Çalıştırma: npx tsx --test tests/dil-iskelet.test.ts

import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { before, test } from "node:test";

import { cloneElement, createElement, Fragment, isValidElement, Suspense, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ekranParadaAcik } from "../src/lib/ekran-para";
import { ekranTipteAcik } from "../src/lib/sube-tipi";

import { istemciKancalari, metin } from "./helpers/sunucu-cizimi";

const require = createRequire(import.meta.url);
const stub = (id: string, exports: unknown) => {
  const p = require.resolve(id);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
};
stub("server-only", {});
istemciKancalari("/panel");

const KOK = join(__dirname, "../src/app/panel");
const MAGAZA = { country: "KE", businessType: "perakende" as const };

/** Sayfanın ilk çizimi: her <Suspense> yerine `fallback`'i, gerisi (başlığın düğmeleri dahil) olduğu gibi */
function kabuk(node: ReactNode): ReactNode {
  if (Array.isArray(node)) return node.map((n, i) => createElement(Fragment, { key: i }, kabuk(n)));
  if (!isValidElement(node)) return node;
  const el = node as ReactElement<Record<string, unknown>>;
  if (el.type === Suspense) return kabuk(el.props.fallback as ReactNode);
  const props = Object.fromEntries(Object.entries(el.props).map(([k, v]) => [k, isValidElement(v) || Array.isArray(v) ? kabuk(v as ReactNode) : v]));
  return cloneElement(el, props);
}

/** Sonraki parçaların ekranları (docs/DIL.md, KALANLAR.md): kullanıcılar ve şubeler henüz çevrilmedi, iskeletleri onlarla düzelir */
const SONRAKI = ["/panel/kullanicilar", "/panel/sube-ekleme", "/panel/subeler", "/panel/subeler/[id]"];

const bekleyen = new Promise<never>(() => {});
const iskeletler = new Map<string, string>();

before(async () => {
  for (const f of (readdirSync(KOK, { recursive: true }) as string[]).filter((x) => /(^|\/)page\.tsx$/.test(x)).sort()) {
    const klasor = dirname(f);
    const adres = klasor === "." ? "/panel" : `/panel/${klasor}`;
    if (!ekranTipteAcik(adres, MAGAZA) || !ekranParadaAcik(adres, "KES", MAGAZA)) continue;
    const sayfa = ((await import(join(KOK, f))) as { default: (p: unknown) => unknown }).default;
    // Kendisi async olan sayfa içerik gelene kadar bir şey çizmez
    if (sayfa.constructor.name === "AsyncFunction") continue;
    let agac: ReactNode;
    try {
      agac = kabuk(sayfa({ searchParams: bekleyen, params: bekleyen }) as ReactNode);
    } catch (e) {
      // Kaldırılmış ekranın adresi yalnız yönlendirir
      if (String((e as { digest?: unknown }).digest).startsWith("NEXT_REDIRECT")) continue;
      throw e;
    }
    iskeletler.set(adres, metin(renderToStaticMarkup(createElement(Fragment, null, agac))).replace(/\s+/g, " ").trim());
  }
});

test("mağazada açılan ekranların en dış iskeletinde yazı yok: başlık okuyanın dili bilinince çizilir", () => {
  for (const adres of ["/panel", "/panel/satislar", "/panel/yardim", "/panel/yardim/personel", "/panel/harcamalar", "/panel/gelir-gider", "/panel/kasa"]) assert.ok(iskeletler.has(adres), `${adres} taranmalı`);
  assert.deepEqual([...iskeletler].filter(([adres, yazi]) => yazi && !SONRAKI.includes(adres)), []);
  // Çevrilen ekran listeden çıkar
  assert.deepEqual(SONRAKI.filter((adres) => !iskeletler.get(adres)), []);
});
