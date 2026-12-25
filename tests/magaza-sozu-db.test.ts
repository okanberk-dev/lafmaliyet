// Mağazanın ekranları gerçek Postgres'te, sayfanın kendisi çizilerek (docs/DIL.md › Mağazanın sözü): Son kararlar okuyanın
// dilinde. Para altınının veritabanı ve "verili" uydurma mağaza (tests/helpers/para-altin-db.ts: Nairobi, KES, perakende).
//
// MAGAZA_SOZU_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/magaza-sozu-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import { createElement } from "react";

import { ALL_BRANCHES } from "../src/lib/branches";
import { cashOutRequestTitle, photoRemovalTitle } from "../src/lib/cash-out-requests";
import { cashDaySubject, correctionTitle, lateTitle } from "../src/lib/cash-requests";
import { closedTitle } from "../src/lib/closed-days";
import type { Dil } from "../src/lib/dil";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { istekNotuMetin } from "../src/lib/istek-notu-metin";
import { istekTuruMetin } from "../src/lib/personel-istek-metin";
import * as s from "../src/server/db/schema";

import { girisYap, KENYA, kur, type Ortam } from "./helpers/para-altin-db";
import { ciz, istemciKancalari, metin } from "./helpers/sunucu-cizimi";

const URL_ = process.env.MAGAZA_SOZU_TEST_DATABASE_URL;
const TURKCE = new Set<string>(TURKCE_ASCII);
const duz = (html: string) => metin(html).replace(/\s+/g, " ").trim();

describe("mağazanın ekranları okuyanın dilinde ve mağazanın sözüyle", { skip: !URL_ && "MAGAZA_SOZU_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;

  before(async () => {
    o = await kur(URL_!, `laffogato_magaza_sozu_${process.pid}`, "verili");
    await o.db.delete(s.staffRequests);
    istemciKancalari("/panel/onaylar");
  });
  after(async () => {
    await o?.kapat();
  });

  /** Yönetici, dili `dil` (Türkçe: dil seçmemiş), seçicide `sube` */
  async function yonetici(dil: Dil, sube: string): Promise<void> {
    await o.db.update(s.users).set({ locale: dil === "en" ? "en" : null }).where(eq(s.users.id, o.users.admin));
    await girisYap(o, o.users.admin, sube);
  }

  test("Onaylar › Son kararlar: başlık ve sistemin notu okuyanın dilinde, yöneticinin notu yazıldığı gibi; kayıt ve Türkçesi aynı", async () => {
    const gun = o.seed.d1;
    const b = KENYA.id;
    const satirlar = [
      { kind: "kapali-gun", title: closedTitle(gun), status: "approved", reviewNote: "Sorry, see you Monday", payload: { branchId: b } },
      { kind: "kasa-duzeltme", title: correctionTitle(gun), status: "superseded", reviewNote: istekNotuMetin.tr.raporSilindi, payload: {} },
      { kind: "kasa-gec", title: lateTitle(gun), status: "superseded", reviewNote: istekNotuMetin.tr.gununRaporuGirildi, payload: { branchId: b } },
      { kind: "kasa-cikan", title: cashOutRequestTitle("duzelt", gun), status: "rejected", reviewNote: "The receipt is missing", payload: { branchId: b } },
      { kind: "foto-kaldir", title: photoRemovalTitle("kasa-z", gun), status: "withdrawn", reviewNote: null, payload: {} },
    ] as const;
    await o.db.insert(s.staffRequests).values(
      satirlar.map((r, i) => ({ ...r, subject: r.kind === "kasa-duzeltme" ? cashDaySubject(gun, b) : `son-karar:${i}`, day: gun, requestedBy: o.users.tuzlaStaff, requestedByName: "Uydurma Personel", message: "", reviewedByName: null })) as never,
    );
    const { RecentDecisions } = await import("../src/app/panel/onaylar/recent-decisions");
    const oku = async (dil: Dil, sube: string) => {
      await yonetici(dil, sube);
      return duz(await ciz(createElement(RecentDecisions as never)));
    };
    const tr = await oku("tr", ALL_BRANCHES);
    for (const r of satirlar) {
      assert.ok(tr.includes(`${istekTuruMetin.tr[r.kind]}: ${r.title.replace(/\s+/g, " ")}`), `Türkçesi kayıttaki gibi: ${r.title}\n${tr}`);
      if (r.reviewNote) assert.ok(tr.includes(r.reviewNote), r.reviewNote);
    }
    const en = await oku("en", ALL_BRANCHES);
    assert.deepEqual(turkceKalanlar(en.replaceAll("Uydurma Personel", ""), TURKCE), [], en);
    for (const beklenen of [/Closed day · 24 November/, /Cash report correction · 24 November/, /Late cash report · 24 November/, /Cash out correction · 24 November/, /Z report photo removal · 24 November|photo removal · 24 November/, /The report was deleted/, /This day’s report was entered/, /Sorry, see you Monday/, /The receipt is missing/]) assert.match(en, beklenen);
    // Tür iki kez yazılmaz ("Closed day: Closed day · …")
    assert.doesNotMatch(en, /(Closed day|Late cash report|Cash out|Cash report correction|Photo removal): /);
    assert.match(await oku("en", b), /Closed day · 24 November/, "mağaza seçiliyken de");
    const kayit = await o.db.select({ title: s.staffRequests.title, not: s.staffRequests.reviewNote }).from(s.staffRequests).orderBy(s.staffRequests.id);
    assert.deepEqual(kayit, satirlar.map((r) => ({ title: r.title, not: r.reviewNote })), "kayıt Türkçe kalır");
  });
});
