// Haftalık özetin tabanı şube ayarından (PN09-taban; docs/HAFTALIK-OZET.md › Başka para birimli şube, docs/PARA-BICIMI.md ›
// PN09), gerçek Postgres'te. Para altınının "verili" kurulumu (tests/helpers/para-altin-db.ts: Nairobi KES perakende, verisiyle)
// ve Nairobi'nin geçen haftaki (24 Kasım) raporuna 150 KES kasa eksiği. Denetimler:
//
// (a) Ayar girilmemişken Nairobi'nin haftalık özeti (maddeler, satırlar, konu, HTML ve düz metin) bu dilimden ÖNCEKİ kodla
//     (taban dal parasut-kapali-ay-testleri, 3fccea5d) aynı girdiden alınan SHA-256'yla bayt bayt aynı; Türk lirası özeti
//     (işletme geneli) Nairobi'nin tabanı girildikten sonra da aynı (tabanı okumaz). Türk lirası özetinin altını para
//     altınlarında (haftalik-ozet), saf şablonları tests/ozet-turkiye-ayni.test.ts'te.
// (b) Yönetici Nairobi'nin tabanını Şube ayarları'ndan girer (saveOzetTabani): 1.000 KES'te 150 KES eksik madde olmaz,
//     150 KES'te olur, boş bırakınca bugünkü sayıya (100 KES) döner. İşlem geçmişi şubenin parasıyla eski → yeni yazar;
//     değişmeyen kayıt yazılmaz. Türk lirası şubesine taban yazılmaz; sıfır ve kesirli taban reddedilir.
// (c) Şube ayarları sayfası: Nairobi'de "Haftalık özetin tabanı" kartı, alanın yanında şubenin para birimi (KES); stok farkı
//     alanı yok (stok kaynağı o şubede kapalı). Tuzla ve Marina'nın sayfasında kart da okuma da yok.
//
// OZET_TABANI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi
// geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/ozet-tabani-db.test.ts

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, describe, mock, test } from "node:test";

import { and, desc, eq } from "drizzle-orm";
import type { ReactElement, ReactNode } from "react";

import { ALL_BRANCHES } from "../src/lib/branches";
import * as s from "../src/server/db/schema";

import { girisYap, KENYA, kur, PAZARTESI, SIMDI, type Ortam } from "./helpers/para-altin-db";
import { ciz, istemciKancalari, metin } from "./helpers/sunucu-cizimi";

const SERVER_URL = process.env.OZET_TABANI_TEST_DATABASE_URL;
const DB_NAME = `laffogato_ozet_tabani_${process.pid}`;

/** Nairobi'nin tabanı girilmemiş haftalık özeti: taban daldaki kodla (3fccea5d) aynı kurulumdan alındı */
const NAIROBI_OZETI_SHA = "66f4cdd23c029b494dfdff7682c200c85c0d796e0307150d2fa31194fb87d541";

const sha = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
const bosluksuz = (v: string | null) => (v ?? "").replace(/[\u00a0\u202f]/g, " ");

describe("Haftalık özetin tabanı şube ayarından (PN09-taban), veritabanında", { skip: !SERVER_URL && "OZET_TABANI_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  type Sayfa = (p: { params: Promise<Record<string, string>> }) => unknown;
  let subeSayfasi: Sayfa;

  before(async () => {
    o = await kur(SERVER_URL!, DB_NAME, "verili");
    // Nairobi'nin geçen haftaki raporunda 150 KES eksik (geçen hafta 23–29 Kasım; tohumun dünü 24 Kasım)
    const r = await o.db
      .update(s.cashReports)
      .set({ cashDiff: -150 })
      .where(and(eq(s.cashReports.branchId, KENYA.id), eq(s.cashReports.date, o.seed.d1)))
      .returning({ id: s.cashReports.id });
    assert.equal(r.length, 1, "Nairobi'nin 24 Kasım raporu yok");
    istemciKancalari("/panel");
    subeSayfasi = (await import("../src/app/panel/subeler/[id]/page")).default as never;
  });

  after(async () => {
    await o?.kapat();
  });

  /** Pazartesi işinin anında Nairobi'nin ve işletme genelinin özeti (önizlemeyle aynı kurucular) */
  async function ozetler() {
    const { buildForeignWeekly, buildWeekly } = await import("../src/server/weekly/collect");
    const { renderWeekly } = await import("../src/server/notify/weekly-template");
    const { listBranches } = await import("../src/server/branches");
    const nairobi = (await listBranches()).find((b) => b.id === KENYA.id)!;
    mock.timers.setTime(PAZARTESI.getTime());
    try {
      const yabanci = await buildForeignWeekly(PAZARTESI, nairobi, { budgetMs: 60_000 });
      const tr = await buildWeekly(PAZARTESI, { budgetMs: 60_000 });
      return {
        nairobi: { ...yabanci, eposta: renderWeekly(yabanci.summary, { today: yabanci.summary.week.day, sube: nairobi.name }) },
        tr: { ...tr, eposta: renderWeekly(tr.summary, { today: tr.summary.week.day }) },
      };
    } finally {
      mock.timers.setTime(SIMDI.getTime());
    }
  }
  const kasaMaddesi = (summary: { items: { source: string; tl: number | null; title: string }[] }) => summary.items.find((i) => i.source === "kasa" && i.tl !== null) ?? null;

  async function kaydet(input: { branchId: string; madde: number | null; stok?: number | null }) {
    const { saveOzetTabani } = await import("../src/server/actions/branch-settings");
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    return saveOzetTabani(input);
  }
  const sonKayit = async () =>
    (await o.db.select({ detail: s.activityLog.detail, branchId: s.activityLog.branchId }).from(s.activityLog).where(eq(s.activityLog.action, "Şube ayarı")).orderBy(desc(s.activityLog.id)).limit(1))[0];

  let trOnce = "";

  test("(a) ayar girilmemişken Nairobi'nin haftalık özeti taban daldakiyle bayt bayt aynı; 100 KES taban, 150 KES eksik madde", async () => {
    const { nairobi, tr } = await ozetler();
    assert.equal(nairobi.allFailed, false);
    const kasa = kasaMaddesi(nairobi.summary);
    assert.ok(kasa, "150 KES eksik madde olmalı (taban 100 KES)");
    assert.equal(bosluksuz(kasa.title), "24 Kasım Salı kasası 150 KES eksik");
    assert.equal(sha({ summary: nairobi.summary, eposta: nairobi.eposta }), NAIROBI_OZETI_SHA);
    trOnce = sha({ summary: tr.summary, eposta: tr.eposta });
  });

  test("(b) yönetici Nairobi'nin tabanını girer: 1.000 KES'te 150 KES eksik madde olmaz, 150'de olur, boşta bugünkü sayı", async () => {
    const r = await kaydet({ branchId: KENYA.id, madde: 1_000 });
    assert.ok(r.ok, JSON.stringify(r));
    assert.deepEqual(r.data, { changed: 1 });
    const kayit = await sonKayit();
    assert.equal(bosluksuz(kayit.detail), "Nairobi · Haftalık özetin tabanı: madde varsayılan (100 KES) → 1.000 KES");
    assert.equal(kayit.branchId, KENYA.id);
    const [satir] = await o.db.select({ value: s.branchSettings.value }).from(s.branchSettings).where(and(eq(s.branchSettings.branchId, KENYA.id), eq(s.branchSettings.grp, "ozet.taban")));
    assert.deepEqual(satir.value, { madde: 1_000, stok: null });

    const bin = await ozetler();
    assert.equal(kasaMaddesi(bin.nairobi.summary), null, "1.000 KES tabanda 150 KES eksik madde olmamalı");
    // Türk lirası özeti Nairobi'nin tabanını okumaz: bayt bayt aynı
    assert.equal(sha({ summary: bin.tr.summary, eposta: bin.tr.eposta }), trOnce);

    // Aynı değer yeniden: değişiklik yok, kayıt yazılmaz
    const ayni = await kaydet({ branchId: KENYA.id, madde: 1_000 });
    assert.ok(ayni.ok, JSON.stringify(ayni));
    assert.deepEqual(ayni.data, { changed: 0 });
    assert.equal(bosluksuz((await sonKayit()).detail), "Nairobi · Haftalık özetin tabanı: madde varsayılan (100 KES) → 1.000 KES");

    assert.ok((await kaydet({ branchId: KENYA.id, madde: 150 })).ok);
    const yuzElli = kasaMaddesi((await ozetler()).nairobi.summary);
    assert.ok(yuzElli, "150 KES tabanda 150 KES eksik madde olmalı");
    assert.equal(yuzElli.tl, 150);

    // Boş: bugünkü sayıya döner; özet yine taban daldakiyle aynı
    assert.ok((await kaydet({ branchId: KENYA.id, madde: null, stok: null })).ok);
    assert.equal(bosluksuz((await sonKayit()).detail), "Nairobi · Haftalık özetin tabanı: madde 150 KES → varsayılan (100 KES)");
    const geri = await ozetler();
    assert.equal(sha({ summary: geri.nairobi.summary, eposta: geri.nairobi.eposta }), NAIROBI_OZETI_SHA);
  });

  test("(b) Türk lirası şubesine taban yazılmaz; sıfır ve kesirli taban reddedilir", async () => {
    const tuzla = await kaydet({ branchId: "tuzla", madde: 1_000 });
    assert.equal(tuzla.ok, false);
    assert.match(String(!tuzla.ok && tuzla.error), /^Tuzla Türk lirasıyla çalışıyor: haftalık özeti işletme geneli özettir/);
    for (const madde of [0, 12.5]) {
      const r = await kaydet({ branchId: KENYA.id, madde });
      assert.equal(r.ok, false, String(madde));
    }
    const satirlar = await o.db.select({ branchId: s.branchSettings.branchId }).from(s.branchSettings).where(eq(s.branchSettings.grp, "ozet.taban"));
    assert.deepEqual(
      satirlar.map((x) => x.branchId),
      [KENYA.id],
    );
  });

  /** Sayfanın sunucu çizimi: Suspense'in içindeki içerik */
  const sayfa = async (id: string) => {
    const dis = subeSayfasi({ params: Promise.resolve({ id }) }) as ReactElement<{ children: ReactNode }>;
    return ciz(dis.props.children);
  };

  test("(c) Şube ayarları: Nairobi'de kart ve alanın yanında KES; stok farkı alanı yok; Tuzla ve Marina'da kart yok", async () => {
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    const html = await sayfa(KENYA.id);
    const ke = bosluksuz(metin(html));
    assert.ok(ke.includes("Haftalık özetin tabanı"), "kart var");
    assert.ok(ke.includes("En küçük tutar"), "tutar alanı");
    assert.ok(ke.includes("Boş bırakırsanız 100 KES"), "varsayılan şubenin parasıyla");
    assert.match(html, /id="ozet-taban-birim"[^>]*>KES</, "alanın yanında para birimi");
    assert.ok(!ke.includes("Stok farkında en küçük tutar"), "stok farkı alanı yok (stok kaynağı kapalı)");
    for (const id of ["tuzla", "marina"]) {
      const tr = metin(await sayfa(id));
      assert.ok(!tr.includes("Haftalık özetin tabanı"), `${id}: kart yok`);
      assert.ok(!tr.includes("En küçük tutar"), `${id}: alan yok`);
    }
  });
});
