// Sorgu gönderilirken saat (Date) okunmaz (src/server/db/retry.ts › saat, src/server/db/canli-tut.ts › simdiMs).
// cacheComponents'ta Next global Date'i yamalar (next/dist/server/node-environment-extensions/date.js; canlıda
// next-server.js, derlemede export/worker.js yükler): Date.now() ve bağımsız değişkensiz new Date() eşzamanlı G/Ç sayılır.
// Aynı istekte çalışan runtime-prefetch çiziminde ('prerender-runtime') bu, çizimi yarıda keser ve günlüğe hata yazar;
// asıl çizimde statik / runtime aşamasını erken bitirir. Şube okuması (branch-scope.ts › istekSecimiOkumasi) bu çizimde
// cookies()'ten sonra drizzle sorgusu gönderir; sarmalayıcı ve canliTut orada eşzamanlı çalışır.
// Bu dosya Next'in Date yamasını yükler ve süreç boyunca açık kalır: ayrı dosyadadır (node:test her dosyayı ayrı süreçte
// çalıştırır). Çalıştırma: npx tsx --test tests/veritabani-saat-okumaz.test.ts

import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { createRequire } from "node:module";
import { afterEach, test } from "node:test";

import { canliTut } from "../src/server/db/canli-tut";
import { withConnectionRetry, type DenemeSuresi, type RetryClient } from "../src/server/db/retry";

const VERCEL = Symbol.for("@vercel/request-context");
const g = globalThis as unknown as Record<symbol, unknown>;

afterEach(() => {
  delete g[VERCEL];
});

function connErr(code: string) {
  return Object.assign(new Error(`write ${code}`), { code });
}

/** İlk `dusen` gönderim CONNECT_TIMEOUT'la düşer, sonrakiler [{ ok: 1 }] */
function sahteIstemci(dusen = 0) {
  let n = 0;
  return {
    unsafe(_query: string) {
      void _query;
      const send = () => (++n <= dusen ? Promise.reject(connErr("CONNECT_TIMEOUT")) : Promise.resolve([{ ok: 1 }]));
      const lazy = (): PromiseLike<unknown> => ({ then: (a, b) => send().then(a, b) });
      return { ...lazy(), values: lazy };
    },
    async begin(...args: unknown[]) {
      const fn = args[args.length - 1] as (sql: string) => unknown;
      if (++n <= dusen) throw connErr("CONNECT_TIMEOUT");
      return fn("işlem-sql");
    },
  } satisfies RetryClient & Record<string, unknown>;
}

/** Sahte Vercel bağlamı: son an kısa, bekleme ~300 ms'de biter (dosya çabuk çıkar) */
function vercelBaglami(sonAn: number) {
  const kayitlar: Promise<unknown>[] = [];
  g[VERCEL] = { get: () => ({ deadline: sonAn, waitUntil: (p: Promise<unknown>) => void kayitlar.push(p) }) };
  return kayitlar;
}

/** Sorgu, yeniden deneme, işlem ve canliTut: hepsinin sonucu ve onRetry'nin süreleri */
async function sorgular() {
  const sureler: (DenemeSuresi | undefined)[] = [];
  const onRetry = (_c: string, _q: string, s?: DenemeSuresi) => void sureler.push(s);
  const sonuc = [
    await withConnectionRetry(sahteIstemci(), { delayMs: 0, izle: canliTut, onRetry }).unsafe("select 1"),
    await withConnectionRetry(sahteIstemci(1), { delayMs: 0, izle: canliTut, onRetry }).unsafe("select 1"),
    await withConnectionRetry(sahteIstemci(1), { delayMs: 0, izle: canliTut, onRetry }).unsafe("select 1").values(),
    await withConnectionRetry(sahteIstemci(), { delayMs: 0, izle: canliTut, onRetry }).begin(() => "gövde"),
    await withConnectionRetry(sahteIstemci(1), { delayMs: 0, izle: canliTut, onRetry }).begin(() => "gövde"),
    canliTut(Promise.resolve()),
  ];
  return { sonuc, sureler };
}

const BEKLENEN = [[{ ok: 1 }], [{ ok: 1 }], [{ ok: 1 }], "gövde", "gövde", true];

test("Date.now hiç çağrılmaz: sorgu, yeniden deneme, işlem ve canliTut (Vercel bağlamı, son an biliniyor)", async () => {
  const kayitlar = vercelBaglami(Date.now() + 1_300);
  const asil = Date.now;
  let cagri = 0;
  // Yalnız src/server/db'den gelen çağrılar sayılır (tsx'in kendi önbelleği de Date.now okur)
  Date.now = () => {
    if (/src[/\\]server[/\\]db[/\\]/.test(new Error().stack ?? "")) cagri++;
    return asil();
  };
  let r: Awaited<ReturnType<typeof sorgular>>;
  try {
    r = await sorgular();
  } finally {
    Date.now = asil;
  }
  assert.equal(cagri, 0, "Date.now çağrıldı");
  assert.deepEqual(r.sonuc, BEKLENEN);
  assert.equal(r.sureler.length, 3);
  for (const s of r.sureler) assert.ok(s && typeof s.denemeMs === "number" && s.omur === true, JSON.stringify(s));
  assert.equal(kayitlar.length, 6, "beş gönderim + bir doğrudan canliTut");
  await Promise.all(kayitlar);
});

test("Next'in Date yamasıyla 'prerender-runtime' çiziminde: sorgular çizimi yarıda kesmez (önce Date.now()'ın kestiği doğrulanır)", async () => {
  // async-local-storage.js global AsyncLocalStorage'ı yüklenirken okur; next-server.js de önce bunu kurar
  (globalThis as unknown as { AsyncLocalStorage?: unknown }).AsyncLocalStorage ??= AsyncLocalStorage;
  const require = createRequire(import.meta.url);
  require("next/dist/server/node-environment-extensions/date");
  const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external") as {
    workUnitAsyncStorage: AsyncLocalStorage<unknown>;
  };
  const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external") as { workAsyncStorage: AsyncLocalStorage<unknown> };

  const cizim = () => ({
    type: "prerender-runtime",
    controller: new AbortController(),
    dynamicTracking: { syncDynamicErrorWithStack: null as unknown, dynamicAccesses: [] as unknown[], isDebugDynamicAccesses: false },
  });
  const icinde = <T>(store: ReturnType<typeof cizim>, fn: () => T): T =>
    workAsyncStorage.run({ route: "/panel/saat-testi" }, () => workUnitAsyncStorage.run(store, fn));

  // Düzeneğin kendisi: çizimin içinde Date.now() ve new Date() çizimi keser
  for (const oku of [() => Date.now(), () => new Date()] as (() => unknown)[]) {
    const k = cizim();
    icinde(k, oku);
    assert.equal(k.controller.signal.aborted, true, `düzenek saat okumasını yakalamalı: ${oku.toString()}`);
    assert.ok(k.dynamicTracking.syncDynamicErrorWithStack, "eşzamanlı G/Ç hatası kaydedilmeli");
  }

  // Sarmalayıcı ve canliTut: aynı çizimde hiçbiri saat okumaz
  const sonAn = Date.now() + 1_300; // çizimin dışında
  const kayitlar = vercelBaglami(sonAn);
  const store = cizim();
  const r = await icinde(store, () => sorgular());
  assert.equal(store.controller.signal.aborted, false, String(store.controller.signal.reason));
  assert.equal(store.dynamicTracking.syncDynamicErrorWithStack, null);
  assert.deepEqual(r.sonuc, BEKLENEN);
  assert.equal(r.sureler.length, 3);
  assert.equal(kayitlar.length, 6);
  await Promise.all(kayitlar);
});
