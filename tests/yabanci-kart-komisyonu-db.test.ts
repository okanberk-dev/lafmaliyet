// Yabancı para birimli şubede Satışlar'ın kart komisyonu (PN06, K-09; docs/PARA-BICIMI.md › Kart komisyonu), gerçek
// Postgres'te, sayfanın sunucu çizimiyle. Para altınının "verili" kurulumu (tests/helpers/para-altin-db.ts: Nairobi KES
// perakende; ay bilgisinin cirosu elle 777.777, kasa raporlarında kart 0):
// - kurulumda ciro elle yazılı: kart tutarı kasa raporlarından alınmaz, "Kart komisyonu" "–" ve nedeni yazılır;
// - ay bilgisinin cirosu boşaltılıp d1'in kasa raporuna 70.000 KES kart, şubeye %1,5 POS oranı yazılınca komisyon
//   70.000 × %1,5 = 1.050 KES (Ayarlar'ın Türk komisyon oranı değil);
// - not "POS komisyonu bu şubede gösterilmez" demez; ₺ ya da TL yok;
// - Tuzla ve "Tümü"nün Satışlar çizimi Nairobi'nin verisi değişmeden önceki ve sonraki hâliyle bayt bayt aynı.
//
// YABANCI_KOMISYON_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda
// kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/yabanci-kart-komisyonu-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { and, eq } from "drizzle-orm";
import type { ReactElement, ReactNode } from "react";

import { ALL_BRANCHES } from "../src/lib/branches";
import * as s from "../src/server/db/schema";

import { girisYap, KENYA, KENYA_TUTAR, kur, type Ortam } from "./helpers/para-altin-db";
import { ciz, istemciKancalari, metin } from "./helpers/sunucu-cizimi";

const SERVER_URL = process.env.YABANCI_KOMISYON_TEST_DATABASE_URL;
const DB_NAME = `laffogato_yabanci_komisyon_${process.pid}`;

/** Kartın değeri: "Kart komisyonu" etiketinin hemen ardından şilin tutarı ya da "–" (notta aynı sözcükler kuralı anlatır) */
const komisyonu = (yazi: string): string | null => /Kart komisyonu\s*(–|-?[\d.]+\s+KES)/.exec(yazi)?.[1]?.replace(/\s+/g, " ") ?? null;

describe("yabancı şubede Satışlar'ın kart komisyonu (PN06), veritabanında", { skip: !SERVER_URL && "YABANCI_KOMISYON_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  let satislar: (p: { searchParams: Promise<Record<string, string>> }) => unknown;
  /** Tuzla ve Tümü'nün Satışlar çizimi Nairobi'nin verisi değişmeden önce */
  const once = new Map<string, string>();

  before(async () => {
    o = await kur(SERVER_URL!, DB_NAME, "verili");
    istemciKancalari("/panel");
    satislar = (await import("../src/app/panel/satislar/page")).default as never;
  });

  after(async () => {
    await o?.kapat();
  });

  const sayfa = async () => {
    const dis = satislar({ searchParams: Promise.resolve({ ay: o.ay }) }) as ReactElement<{ children: ReactNode }>;
    return ciz(dis.props.children);
  };
  const turkiye = async () => {
    const out = new Map<string, string>();
    for (const kapsam of ["tuzla", ALL_BRANCHES]) {
      await girisYap(o, o.users.admin, kapsam);
      out.set(kapsam, await sayfa());
    }
    return out;
  };
  const nairobi = async () => {
    await girisYap(o, o.users.admin, KENYA.id);
    const yazi = metin(await sayfa());
    assert.doesNotMatch(yazi, /₺|\bTL\b/, "Türk lirası işareti yok");
    assert.doesNotMatch(yazi, /POS komisyonu bu şubede gösterilmez/, "eski not yok");
    return yazi;
  };

  test("ciro elle yazılı: kart tutarı bilinmez, komisyon '–' ve nedeni", async () => {
    for (const [k, v] of await turkiye()) once.set(k, v);
    const yazi = await nairobi();
    assert.equal(komisyonu(yazi), "–");
    assert.match(yazi, /Kart tutarı kasa raporlarından alınmadı \(ciro ya da kartlı oran elle yazıldı ya da rapor yok\)/);
    assert.match(yazi, /Kart komisyonu kasa raporlarındaki kart × şubenin POS oranı \(Şubeler\)/, "not komisyonun kuralını söyler");
    assert.match(yazi, /ciro ya da kartlı oran elle yazıldıysa/, "not elle yazılan kartlı oranı da söyler");
    assert.match(yazi, /Kâr \/ zarara girmez\./, "not komisyonun kâra girmediğini söyler");
  });

  test("ciro kasadan: komisyon = kasa raporlarındaki kart × şubenin POS oranı, şilinle; M-Pesa kart sayılmaz", async () => {
    const b = KENYA.id;
    await o.db.update(s.months).set({ posRevenue: null, openDays: null }).where(and(eq(s.months.month, o.ay), eq(s.months.branchId, b)));
    // M-Pesa "Diğer"in içindeki pay (docs/KASA-RAPORU.md › Mobil para): kart değildir, komisyona girmez
    await o.db
      .update(s.cashReports)
      .set({ card: 70_000, other: 30_000, mobileMoney: 30_000, cash: KENYA_TUTAR - 100_000 })
      .where(and(eq(s.cashReports.date, o.seed.d1), eq(s.cashReports.branchId, b)));
    await o.db.update(s.branches).set({ posRate: 0.015 }).where(eq(s.branches.id, b));

    const yazi = await nairobi();
    assert.equal(komisyonu(yazi), "1.050 KES");
    assert.match(yazi, /Kart 70\.000\s+KES × POS oranı %1,5 \(Şubeler\)/);
  });

  test("Tuzla ve Tümü: Nairobi'nin komisyonu yazılınca Satışlar bayt bayt aynı", async () => {
    const sonra = await turkiye();
    assert.equal(sonra.size, 2);
    for (const [k, html] of sonra) {
      assert.equal(html, once.get(k), `${k}: çizim değişti`);
      assert.doesNotMatch(metin(html), /\bKES\b/, `${k}: şilin yok`);
    }
  });
});
