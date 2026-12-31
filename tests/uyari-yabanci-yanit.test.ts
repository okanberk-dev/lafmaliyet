// Eyleme panel yerine aradaki sunucu yanıt verirse (barındırmanın süre sınırı 504, düşen işlev 502, büyük gövde 413):
// Next'in tarayıcıdaki kendi kodu (server-action-reducer) bu bilgisayardaki küçük bir sunucuya gerçekten istek atar ve attığı
// hata sınıflandırılır (src/lib/uyari/siniflandir.ts). Neden "bu ekranda bir sorun oldu" (P-901) yazılmaz: süre dolduysa
// P-203, ötekinde P-202. Next bu iletisini değiştirirse ilk düşen bu testtir.
// Çalıştırma: npx tsx --test tests/uyari-yabanci-yanit.test.ts

import assert from "node:assert/strict";
import http from "node:http";
import Module, { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";

import { istekCumlesi } from "../src/lib/uyari/cumle";
import { ekranHatasi, istekHatasi } from "../src/lib/uyari/siniflandir";

/** Barındırmanın düz metinli hata sayfası: başlık, kod, istek numarası */
const sayfasi = (baslik: string, kod: string) => `${baslik}\n\n${kod}\n\nfra1::abcde-1790000000000-0123456789ab\n`;
const DUZ = "text/plain";
const YANITLAR = {
  "504, web sayfası": { durum: 504, tur: "text/html; charset=utf-8", govde: "<h1>504 Gateway Time-out</h1>", kod: "P-202" },
  "504, düz metin, karakter kümesi yazılı": { durum: 504, tur: `${DUZ}; charset=utf-8`, govde: sayfasi("An error occurred with your deployment", "FUNCTION_INVOCATION_TIMEOUT"), kod: "P-202" },
  "504, düz metin": { durum: 504, tur: DUZ, govde: sayfasi("An error occurred with your deployment", "FUNCTION_INVOCATION_TIMEOUT"), kod: "P-203" },
  "504, ağ geçidi": { durum: 504, tur: DUZ, govde: "upstream request timeout", kod: "P-203" },
  "413, düz metin": { durum: 413, tur: DUZ, govde: sayfasi("Request Entity Too Large", "FUNCTION_PAYLOAD_TOO_LARGE"), kod: "P-202" },
  "413, web sayfası": { durum: 413, tur: "text/html", govde: "<h1>413 Request Entity Too Large</h1>", kod: "P-202" },
  "500, düşen işlev": { durum: 500, tur: DUZ, govde: sayfasi("A server error has occurred", "FUNCTION_INVOCATION_FAILED"), kod: "P-202" },
  "502, düz metin": { durum: 502, tur: DUZ, govde: "Bad Gateway", kod: "P-202" },
  "502, veri": { durum: 502, tur: "application/json", govde: "{}", kod: "P-202" },
} as const;

type Eylem = { actionId: string; actionArgs: unknown[]; resolve: (v: unknown) => void; reject: (e: unknown) => void };
let nextEylemi: (state: unknown, eylem: Eylem) => unknown;
let sunucu: http.Server;
const eski = { window: globalThis.window, document: globalThis.document, location: globalThis.location, self: globalThis.self };

before(async () => {
  // Next'in tarayıcı kodu yüklenirken baktığı kadar tarayıcı
  const bos = () => {};
  const yer = new URL("http://127.0.0.1/panel");
  Object.assign(globalThis, { window: Object.assign(Object.create(globalThis), { addEventListener: bos, location: yer }), document: { documentElement: { dataset: {}, removeAttribute: bos } }, location: yer, self: globalThis });
  // Derleme bu adı Next'in kendi kopyasına bağlar
  const require = createRequire(import.meta.url);
  const cozucu = Module as unknown as { _resolveFilename: (ad: string, ...a: unknown[]) => string };
  const coz = cozucu._resolveFilename;
  cozucu._resolveFilename = function (ad, ...a) {
    return coz.call(this, ad === "react-server-dom-webpack/client" ? require.resolve("next/dist/compiled/react-server-dom-turbopack/client.browser") : ad, ...a);
  };
  try {
    nextEylemi = require("next/dist/client/components/router-reducer/reducers/server-action-reducer").serverActionReducer;
  } finally {
    cozucu._resolveFilename = coz;
  }
  sunucu = http.createServer((istek, yanit) => {
    const y = YANITLAR[decodeURIComponent(istek.url!.slice(1)) as keyof typeof YANITLAR];
    istek.resume().on("end", () => yanit.writeHead(y.durum, { "content-type": y.tur }).end(y.govde));
  });
  await new Promise<void>((r) => sunucu.listen(0, "127.0.0.1", r));
});
after(async () => {
  sunucu.closeAllConnections();
  await new Promise((r) => sunucu.close(r));
  Object.assign(globalThis, eski);
});

/** Eylem çağrısının attığı hata */
const cagir = (ad: string): Promise<unknown> =>
  new Promise((resolve, reject) => {
    const canonicalUrl = `http://127.0.0.1:${(sunucu.address() as AddressInfo).port}/${encodeURIComponent(ad)}`;
    nextEylemi({ canonicalUrl, tree: ["", {}], nextUrl: null }, { actionId: "a".repeat(42), actionArgs: [], resolve: () => reject(new Error("yanıt gelmemeliydi")), reject: resolve });
  });

test("aradaki sunucunun yanıtı bu ekrana yorulmaz: süre dolduysa P-203, ötekinde P-202; 'yapılmış olabilir' yazar", async () => {
  for (const [ad, { kod, govde }] of Object.entries(YANITLAR)) {
    const e = await cagir(ad);
    assert.ok(e instanceof Error && !("digest" in e), ad);
    const h = istekHatasi(e, { gitmedi: false });
    assert.equal(h.kod, kod, `${ad}: ${e.message}`);
    assert.equal(ekranHatasi(e, { cevrimici: true }).kod, kod, ad);
    const metin = istekCumlesi(h, "kayit", "tr");
    assert.match(metin, /yapılmış olabilir/);
    assert.ok(!metin.includes(govde.split("\n")[0]), "yanıtın metni ekrana çıkmaz");
  }
});

test("sunucu yanıt verdiyse istek gitmiştir: internet sonra kopsa da 'Kaydedilmedi' yazılmaz", async () => {
  assert.equal(istekHatasi(await cagir("502, veri"), { gitmedi: true }).kod, "P-202");
});

test("ekranın kendi hatası P-901 kalır", () => {
  for (const ileti of ["Cannot read properties of undefined", "timeout is not defined", "FUNCTION is not a function", "Beklenmeyen satır:\n  urun_adi\n", ""]) assert.equal(istekHatasi(new Error(ileti), { gitmedi: false }).kod, "P-901", ileti);
});
