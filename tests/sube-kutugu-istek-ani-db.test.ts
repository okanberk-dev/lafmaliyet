// Şube seçimi Next'in ön getirme çiziminde veritabanını okumaz (src/server/branch-scope.ts › istekSecimiOkumasi,
// src/server/istek-ani.ts), gerçek Postgres'te ve Next'in kendi evre depolarıyla.
//
// Next her sayfa isteğinde sayfayı çizdikten sonra aynı istekte bir de çalışma anı ön getirmesi çizer (prerender-runtime)
// ve onu yarıda bırakır. O çizimde şube kütüğü okunuyordu: bağlantısı yanıttan sonra yarıda kalabiliyordu (docs/DEPLOY.md
// §3). Şimdi seçim `istekAni`'de (gerçek `connection()`) durur; çizim bitince ret HANGING_PROMISE_REJECTION ile gelir ve
// yutulmaz.
//
// Denetlenen:
// 1. Ön getirme çiziminde seçim (`currentBranchScope`, `currentBranchScopeDurumu`) ve para biçimi (`seciliPara`,
//    `seciliParaDurumu`) beklemede kalır, veritabanına hiç sorgu gitmez (şube kütüğü dahil).
// 2. Çizim bitince dördü de çizimin bitişiyle reddedilir: seçim "Tümü"ye düşmez, "okunamadı" sayılmaz, '[para] …
//    okunamadı' satırı yazılmaz.
// 3. Aynı oturumun asıl isteği (ön getirme dışında) seçimi ve para birimini bugünkü gibi okur (Tuzla, Marina, Tümü TRY;
//    Nairobi KES).
// Kütüğün kendi okuma hatasında seçimin "Tümü"ye düşüp "okunamadı" sayılması değişmedi: tests/para-bicimi-db.test.ts.
//
// Next sunucusu açılışta `globalThis.AsyncLocalStorage`'ı kurar; burada da kurulur (öbür veritabanı testleri kurmaz, o
// yüzden bu ayrı dosyadadır).
//
// SUBE_ISTEK_ANI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).

import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { ALL_BRANCHES } from "../src/lib/branches";

import { girisYap, kur, yeniIstek, type Ortam } from "./helpers/para-altin-db";

// Next'in herhangi bir modülü yüklenmeden önce (Next'in depoları yüklenirken bunu bir kez okur)
(globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage ??= AsyncLocalStorage;

const SERVER_URL = process.env.SUBE_ISTEK_ANI_TEST_DATABASE_URL;
const skip = SERVER_URL ? false : "SUBE_ISTEK_ANI_TEST_DATABASE_URL verilmedi";

interface Depo {
  run: <R>(store: unknown, fn: () => R) => R;
}

/**
 * `fn`'i Next'in çalışma anı ön getirme çiziminin evresinde koşar (Next'in kendi depoları): `connection()` burada askıda
 * kalır, `sinyal` kesilince HANGING_PROMISE_REJECTION ile reddedilir (next/dist/server/request/connection.js)
 */
function onGetirmeCiziminde<T>(sinyal: AbortSignal, fn: () => Promise<T>): Promise<T> {
  const req = createRequire(import.meta.url);
  const { workAsyncStorage } = req("next/dist/server/app-render/work-async-storage.external") as { workAsyncStorage: Depo };
  const { workUnitAsyncStorage } = req("next/dist/server/app-render/work-unit-async-storage.external") as { workUnitAsyncStorage: Depo };
  const isDeposu = { route: "/panel", forceStatic: false, dynamicShouldError: false };
  const cizimDeposu = { type: "prerender-runtime", phase: "render", renderSignal: sinyal };
  return workAsyncStorage.run(isDeposu, () => workUnitAsyncStorage.run(cizimDeposu, fn));
}

/** `fn` koşarken veritabanına giden sorgular */
async function sorgulariYakala<T>(o: Ortam, fn: () => Promise<T>): Promise<{ out: T; sorgular: string[] }> {
  const client = o.db.$client as unknown as { unsafe: (q: string, ...rest: unknown[]) => unknown };
  const asil = client.unsafe;
  const sorgular: string[] = [];
  client.unsafe = (q: string, ...rest: unknown[]) => {
    sorgular.push(q);
    return asil.call(client, q, ...rest);
  };
  try {
    return { out: await fn(), sorgular };
  } finally {
    client.unsafe = asil;
  }
}

describe("şube seçimi ön getirme çiziminde veritabanını okumaz", { skip }, () => {
  let o: Ortam;

  before(async () => {
    o = await kur(SERVER_URL!, `laffogato_sube_istek_ani_${process.pid}`, "verisiz");
  });
  after(async () => {
    await o?.kapat();
  });

  test("ön getirme çiziminde kütük okunmaz; çizim bitince seçim 'Tümü'ye düşmez, 'okunamadı' sayılmaz, günlüğe yazılmaz", async () => {
    const { currentBranchScope, currentBranchScopeDurumu } = await import("../src/server/branch-scope");
    const { seciliPara, seciliParaDurumu } = await import("../src/server/para");
    for (const k of ["nairobi", "tuzla", "marina", ALL_BRANCHES]) {
      await girisYap(o, o.users.admin, k);
      yeniIstek();
      const bitir = new AbortController();
      const hatalar: unknown[] = [];
      const asilHata = console.error;
      console.error = (...a: unknown[]) => void hatalar.push(a);
      let sonuc: { out: PromiseSettledResult<unknown>[]; sorgular: string[] };
      try {
        sonuc = await sorgulariYakala(o, () =>
          onGetirmeCiziminde(bitir.signal, async () => {
            const hepsi = Promise.allSettled([currentBranchScope(), currentBranchScopeDurumu(), seciliParaDurumu(), seciliPara()]);
            // Çizim sürerken hiçbiri sonuçlanmaz: okuma istekAni'de bekler
            const durum = await Promise.race([hepsi.then(() => "bitti"), new Promise((r) => setTimeout(() => r("askıda"), 50))]);
            assert.equal(durum, "askıda", `${k}: ön getirme çiziminde seçim beklemede`);
            bitir.abort();
            return hepsi;
          }),
        );
      } finally {
        console.error = asilHata;
      }
      assert.deepEqual(sonuc.sorgular, [], `${k}: ön getirme çizimi veritabanına hiç sorgu göndermedi (şube kütüğü dahil)`);
      assert.equal(sonuc.out.length, 4);
      for (const [i, r] of sonuc.out.entries()) {
        assert.equal(r.status, "rejected", `${k}: ${i}. okuma 'Tümü'ye ya da '—'ye düşmedi, reddedildi`);
        assert.equal((r as PromiseRejectedResult).reason?.digest, "HANGING_PROMISE_REJECTION", `${k}: ${i}. okumanın reddi çizimin bitişi`);
      }
      assert.deepEqual(hatalar, [], `${k}: '[para] … okunamadı' satırı yazılmadı`);

      // Aynı oturumun asıl isteği (ön getirme dışında): seçim ve para birimi bugünkü gibi
      yeniIstek();
      assert.deepEqual(await currentBranchScopeDurumu(), { scope: k, okunamadi: false }, `${k}: asıl istekte seçim okunur`);
      assert.equal(await currentBranchScope(), k);
      assert.deepEqual(await seciliParaDurumu(), { birim: k === "nairobi" ? "KES" : "TRY" }, k);
    }
  });
});
