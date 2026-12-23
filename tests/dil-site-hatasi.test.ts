// Site bağlantısının hata cümleleri okuyanın dilinde (src/lib/site-menu/site-hata-metin.ts), veritabanısız ve ağsız:
// cümleleri kuran Türkçe işlevlerin bütün sonuçları denenir, İngilizcesinde Türkçe kalmaz; Türkçe okuyanda aynı metin.
// Çalıştırma: npx tsx --test tests/dil-site-hatasi.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, test } from "node:test";

import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { siteFailureText } from "../src/lib/site-menu/sold-out";
import { BROKEN_LINK_ERROR, NOT_LISTED_VISIBILITY_ERROR, pullFailureMessage, pushFailureMessage, siteStateMessage, staleMessage, type PushFailure } from "../src/lib/site-menu/push";
import { parseSiteMenuList } from "../src/lib/site-menu/schema";
import { siteHatasi } from "../src/lib/site-menu/site-hata-metin";
import { parseSiteOrders } from "../src/lib/site-orders/schema";
import { siparisMetin } from "../src/lib/site-orders/siparis-metin";
import { zMetin } from "../src/lib/dil/hata";

let salesFailureMessage: typeof import("../src/server/site-sales/sync").salesFailureMessage;
before(async () => {
  const require = createRequire(import.meta.url);
  const p = require.resolve("server-only");
  require.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
  ({ salesFailureMessage } = await import("../src/server/site-sales/sync"));
});

const turkce = (s: string) => turkceKalanlar(s, TURKCE_ASCII).length > 0;
const hatasi = (f: () => unknown): string => {
  try {
    f();
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error("hata beklenirdi");
};
const YAPILMADI = zMetin(siparisMetin, (m) => m.urunTukendiYapilmadi);
const SONUCLAR = ["fiyat değişmedi", "değişiklikler kaydedilmedi", YAPILMADI];

const HATALAR: PushFailure[] = [
  { kind: "off" },
  { kind: "network" },
  { kind: "timeout" },
  ...[400, 401, 404, 409, 413, 500, 502, 503].map((status) => ({ kind: "http" as const, status })),
  ...["priceMinor", "priceMinorL", "isActive", "actor", "id", "fields", "body", "expect"].map((field) => ({ kind: "http" as const, status: 400, field })),
  ...["stale", "not_listed", "site_closed", "archived", "single_size"].map((error) => ({ kind: "http" as const, status: 409, error })),
  { kind: "http", status: 404, error: "not_found" },
  { kind: "http", status: 404, error: null },
];

function cumleler(): string[] {
  return [
    ...HATALAR.map(pullFailureMessage),
    ...HATALAR.flatMap((h) => SONUCLAR.flatMap((s) => [pushFailureMessage(h, s), `${pullFailureMessage(h)}; ${s}.`])),
    ...(["not_listed", "site_closed", "archived"] as const).flatMap((e) => [true, false].map((yeni) => siteStateMessage(e, YAPILMADI, yeni))),
    ...[true, false].flatMap((reloaded) => [null, 125_050].map((sitePrice) => staleMessage("fiyat değişmedi", { reloaded, sitePrice }))),
    BROKEN_LINK_ERROR,
    NOT_LISTED_VISIBILITY_ERROR,
    salesFailureMessage({ kind: "timeout" }),
    salesFailureMessage({ kind: "network" }),
    ...[400, 401, 404, 422, 503, 500].map((status) => salesFailureMessage({ kind: "http", status })),
    hatasi(() => parseSiteOrders({})),
    hatasi(() => parseSiteOrders({ version: 99 })),
    hatasi(() => parseSiteOrders({ version: 1 })),
    hatasi(() => parseSiteMenuList({})),
    hatasi(() => parseSiteMenuList({ version: 99 })),
    `${hatasi(() => parseSiteMenuList({ version: 99 }))}; ${YAPILMADI}.`,
    hatasi(() => parseSiteMenuList({ version: 1 })),
    "Sitede panel sipariş ucu yok (laffogato.net güncel değil)",
    "Sitenin sipariş yanıtı okunamadı",
    "Sitenin menü yanıtı okunamadı",
    "Bilinmeyen hata",
  ];
}

test("sitenin bütün hata cümleleri İngilizcede Türkçesiz, Türkçede olduğu gibi", () => {
  for (const t of cumleler()) {
    assert.equal(siteHatasi(t, "tr"), t);
    const en = siteHatasi(t, "en");
    assert.ok(!turkce(en), `${t}\n→ ${en}`);
  }
});

test("değer taşıyan cümle: durum kodu, fiyat ve panelde ne olmadığı yerinde", () => {
  assert.equal(siteHatasi("Site yanıt vermedi (HTTP 502)", "en"), "The site didn’t answer (HTTP 502)");
  assert.equal(siteHatasi(pushFailureMessage({ kind: "http", status: 502 }), "en"), "Couldn’t reach the site (HTTP 502); the price wasn’t changed. Try again.");
  assert.match(siteHatasi(staleMessage("fiyat değişmedi", { reloaded: true, sitePrice: 125_050 }), "en").replace(/\s/g, " "), /\(now 1,250\.50? ₺ on the site\); the price wasn’t changed\. The site’s current value/);
});

test("sitenin kendi yazdığı neden çevrilmez, çevresi çevrilir", () => {
  assert.equal(siteHatasi(pushFailureMessage({ kind: "http", status: 400, message: "Ad uygun; değil." }, "fiyat değişmedi"), "en"), "The site didn’t accept it: Ad uygun; değil; the price wasn’t changed.");
  assert.equal(siteHatasi("tanınmayan cümle", "en"), "tanınmayan cümle");
});

test("yöneticinin Tükendi dokunuşunda ek de aynı dilde", () => {
  const h: PushFailure = { kind: "http", status: 401 };
  assert.ok(!turkce(siteFailureText(siteHatasi(pushFailureMessage(h, YAPILMADI), "en"), h, "admin", {}, "en")));
});
