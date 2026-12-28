// İndirilen dosyanın hatası (P-401; src/server/errors/dosya.ts, docs/UYARILAR.md): neden ve kayıt numarası düz metinde, aynı numara
// günlükte ve hata kaydında; hatanın kendi iletisi ve adresin sorgusu yanıtta yok.
// Çalıştırma: npx tsx --test tests/uyari-dosya.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, beforeEach, test } from "node:test";

import type { ErrorEntry } from "../src/lib/error-log";
import { uyariOku } from "../src/lib/uyari/cumle";

const kayitlar: ErrorEntry[] = [];
let dosyaHatasi: typeof import("../src/server/errors/dosya").dosyaHatasi;

before(async () => {
  const require = createRequire(import.meta.url);
  const stub = (id: string, exports: unknown) => {
    const p = require.resolve(id);
    require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
  };
  stub("server-only", {});
  stub(require.resolve("../src/server/errors/store"), { reportError: async (e: ErrorEntry) => void kayitlar.push(e) });
  ({ dosyaHatasi } = await import("../src/server/errors/dosya"));
});
beforeEach(() => void (kayitlar.length = 0));

const ISTEK = { nextUrl: { pathname: "/api/export/rapor", searchParams: new URLSearchParams("sube=gizli-sube") }, method: "GET" };

async function dene(e: unknown, tur: Parameters<typeof dosyaHatasi>[1] = "rapor", dil: "tr" | "en" = "tr") {
  const gunluk: string[] = [];
  const { error } = console;
  console.error = (a: unknown) => void gunluk.push(String(a));
  try {
    const r = dosyaHatasi(e, tur, ISTEK, dil);
    return { r, metin: await r.text(), gunluk: gunluk.join("\n") };
  } finally {
    console.error = error;
  }
}

test("nedeni ve kayıt numarasıyla; numara günlükte ve hata kaydında aynı", async () => {
  const { r, metin, gunluk } = await dene(Object.assign(new Error("Ayşe Örnek 0532 000 00 00"), { code: "57014" }));
  assert.equal(r.status, 500);
  assert.equal(r.headers.get("content-type"), "text/plain; charset=utf-8");
  assert.equal(r.headers.get("cache-control"), "no-store");
  const { kod, kayit } = uyariOku(metin)!;
  assert.equal(kod, "P-401");
  assert.equal(metin, `Rapor dosyası hazırlanamadı: işlem çok uzun sürdü. Verileriniz duruyor; yeniden deneyin. (P-401, kayıt ${kayit})`);
  assert.equal(kayitlar.length, 1);
  assert.deepEqual([kayitlar[0].digest, kayitlar[0].path, kayitlar[0].route, kayitlar[0].source], [`P-401.${kayit}`, "/api/export/rapor", "/api/export/rapor", "server"]);
  assert.ok(gunluk.includes(`P-401.${kayit}`));
  assert.doesNotMatch(metin + gunluk, /Ayşe|0532|gizli-sube/);
});

test("dört dosyanın adı iki dilde; tanınmayan hata 'panelin içinde bir sorun oldu'", async () => {
  const adlar = { disa: ["Dışa aktarım dosyası", "the export file"], rapor: ["Rapor dosyası", "the report file"], paket: ["Muhasebe paketi", "the accounting package"], aylik: ["Aylık muhasebe dosyası", "the monthly accounting file"] } as const;
  for (const [tur, [tr, en]] of Object.entries(adlar) as [keyof typeof adlar, readonly [string, string]][]) {
    assert.match((await dene(new Error("x"), tur)).metin, new RegExp(`^${tr} hazırlanamadı: panelin içinde bir sorun oldu\\. .+ \\(P-401, kayıt \\d{6}\\)$`));
    assert.match((await dene(new Error("x"), tur, "en")).metin, new RegExp(`^Couldn’t prepare ${en}: something failed inside the panel\\. .+ \\(P-401, record \\d{6}\\)$`));
  }
});

test("kapalı veritabanı: hatanın kendi numarası ve kodu kalır (kaydın kapısı ona bakar)", async () => {
  const { metin } = await dene(Object.assign(new Error("Failed query"), { digest: "kota-2871234567" }), "paket");
  assert.equal(metin, "Muhasebe paketi hazırlanamadı: panel veritabanına ulaşamıyor (aylık kullanım hakkı doldu). Verileriniz duruyor; yeniden deneyin. (P-401, kayıt 2871234567)");
  assert.equal(kayitlar[0].digest, "kota-2871234567");
});
