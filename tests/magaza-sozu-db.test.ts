// Mağazanın ekranları gerçek Postgres'te, sayfanın kendisi çizilerek (docs/DIL.md › Mağazanın sözü): Son kararlar okuyanın
// dilinde; mağazada açık sayfaların hiçbirinde kafeye özgü söz yok (iki dilde), kafede metin bugünkü gibi. Para altınının veritabanı ve "verili" uydurma mağaza (tests/helpers/para-altin-db.ts: Nairobi, KES, perakende).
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
import { EKRAN_PARA_SINIFI, ekranParadaAcik } from "../src/lib/ekran-para";
import { ekranParaMetin } from "../src/lib/ekran-para-metin";
import { istekNotuMetin } from "../src/lib/istek-notu-metin";
import { istekTuruMetin } from "../src/lib/personel-istek-metin";
import { ekranTipteAcik, type SubeTipi, tipKapaliMetni, tipliEkran } from "../src/lib/sube-tipi";
import * as s from "../src/server/db/schema";

import { kafeSozleri } from "./helpers/kafe-sozu";
import { girisYap, KENYA, kur, type Ortam } from "./helpers/para-altin-db";
import { balonlariAc, ciz, istemciKancalari, metin } from "./helpers/sunucu-cizimi";

const URL_ = process.env.MAGAZA_SOZU_TEST_DATABASE_URL;
const MAGAZA_TIPI: SubeTipi = { businessType: "perakende", sector: null, country: KENYA.country };
const TURKCE = new Set<string>(TURKCE_ASCII);
const duz = (html: string) => metin(html).replace(/\s+/g, " ").trim();

describe("mağazanın ekranları okuyanın dilinde ve mağazanın sözüyle", { skip: !URL_ && "MAGAZA_SOZU_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;

  before(async () => {
    istemciKancalari("/panel/onaylar");
    balonlariAc();
    o = await kur(URL_!, `laffogato_magaza_sozu_${process.pid}`, "verili");
    await o.db.delete(s.staffRequests);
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

  /** Mağazada açık sayfalar (kapalıların başlığı ve kartı ayrı testte); `[id]`: mağazanın kendi listesi */
  const SAYFALAR = [
    "/panel",
    "/panel/bugun",
    "/panel/onaylar",
    "/panel/kasa",
    "/panel/vardiya",
    "/panel/hatirlaticilarim",
    "/panel/kontrol",
    "/panel/kontrol/duzenle",
    "/panel/kontrol/duzenle/[id]",
    "/panel/satislar",
    "/panel/giderler",
    "/panel/harcamalar",
    "/panel/gelir-gider",
    "/panel/raporlar/kayip",
    "/panel/raporlar/kacak",
    "/panel/kasa/teslim",
    "/panel/kontrol/gecmis",
    "/panel/personel/belgeler",
    "/panel/magaza/stok",
    "/panel/magaza/urunler",
    "/panel/magaza/urun-bul",
    "/panel/magaza/sayim",
    "/panel/magaza/mal-kabul",
    "/panel/magaza/stok-cikisi",
    "/panel/magaza/depolar",
    "/panel/magaza/depo-transferi",
    "/panel/magaza/bolumler-arasi",
    "/panel/yardim",
    "/panel/yardim/personel",
  ] as const;

  let liste = 0;
  async function sayfa(yol: string): Promise<string> {
    istemciKancalari(yol);
    const mod = (await import(`../src/app${yol}/page`)) as { default: unknown };
    return ciz(createElement(mod.default as never, { searchParams: Promise.resolve({}), params: Promise.resolve({ id: String(liste) }) } as never));
  }

  test("mağaza seçiliyken açık sayfaların hiçbirinde kafeye özgü söz yok, İngilizcede ve Türkçede", async () => {
    await o.db.delete(s.staffRequests);
    const gun = o.seed.d1;
    await o.db.insert(s.staffRequests).values({
      kind: "kasa-gec", title: lateTitle(gun), status: "rejected", reviewNote: "The receipt is missing", payload: { branchId: KENYA.id },
      subject: "son-karar:magaza", day: gun, requestedBy: o.users.tuzlaStaff, requestedByName: "Uydurma Personel", message: "", reviewedByName: null,
    } as never);
    [{ id: liste }] = await o.db.insert(s.checklistTemplates).values({ name: "Opening", branchId: KENYA.id, opensAt: "09:00", dueAt: "10:00", weekdays: [1, 2, 3, 4, 5, 6, 7] } as never).returning({ id: s.checklistTemplates.id });
    const bulunan: string[] = [];
    for (const dil of ["en", "tr"] as const) {
      await yonetici(dil, KENYA.id);
      for (const yol of SAYFALAR) {
        const html = await sayfa(yol);
        assert.match(html, /<h1/, `${yol} ${dil}: sayfa çizilmedi`);
        // Tohumun uydurma ürünü ("Nairobi Espresso") elle yazılan satırın adıdır, panelin sözü değil
        for (const soz of kafeSozleri(html.replaceAll("Nairobi Espresso", "Nairobi Ürünü"))) bulunan.push(`${yol} ${dil}: ${soz}`);
      }
    }
    assert.deepEqual(bulunan, []);
  });

  test("Hesabım: mağazada parola açıklaması kafeyi anmaz, kafede bugünkü gibi", async () => {
    await yonetici("tr", KENYA.id);
    const magazada = duz(await sayfa("/panel/hesap"));
    assert.match(magazada, /\(12345678, işletmenin adı, e-postanız\)/);
    await yonetici("tr", "tuzla");
    assert.match(duz(await sayfa("/panel/hesap")), /\(12345678, kafenin adı, e-postanız\)/);
  });

  test("kafe seçiliyken sözler bugünkü gibi; mağazayı da içeren Tümü'de tür sayılmaz", async () => {
    await yonetici("tr", "tuzla");
    assert.match(duz(await sayfa("/panel/onaylar")), /Personelin önerileri ve istekleri: kasa, zayi ve ikram, karaoke, reçete\. Ret notunuz/);
    assert.match(await sayfa("/panel/hatirlaticilarim"), /placeholder="ör\. Süt siparişi ver"/);
    assert.match(await sayfa("/panel/vardiya"), /“18-02 bar”[^<]*karaoke rezervasyonlarının/);
    await yonetici("en", "tuzla");
    assert.match(duz(await sayfa("/panel/onaylar")), /Staff proposals and requests: cash, waste and comps, karaoke, recipes\. Staff can/);
    await yonetici("tr", ALL_BRANCHES);
    const karma = duz(await sayfa("/panel/onaylar"));
    assert.match(karma, /Personelin önerileri ve istekleri\. Ret notunuz/);
  });

  /** Mağazada kapalı her ekran (tip ya da para birimi); `[id]` ve `[cari]` uydurma */
  const KAPALI = Object.keys(EKRAN_PARA_SINIFI).filter((yol) => !ekranTipteAcik(yol, MAGAZA_TIPI) || !ekranParadaAcik(yol, KENYA.currency, MAGAZA_TIPI));

  test("kapalı ekranın başlığı kartıyla aynı dilde ve adda; açıklaması ve düğmesi yok", async () => {
    const { ekranAdi } = await import("../src/server/ekran-tipi");
    assert.ok(KAPALI.length > 25, KAPALI.join(", "));
    const kusur: string[] = [];
    for (const dil of ["en", "tr"] as const) {
      await yonetici(dil, KENYA.id);
      for (const yol of KAPALI) {
        istemciKancalari(yol);
        const mod = (await import(`../src/app${yol}/page`)) as { default: unknown };
        const html = await ciz(createElement(mod.default as never, { searchParams: Promise.resolve({}), params: Promise.resolve({ id: "1", cari: "uydurma" }) } as never));
        const basliklar = [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/g)].map((m) => duz(m[1]));
        const bas = duz(/<header[\s\S]*?<\/header>/.exec(html)?.[0] ?? "");
        const sayfa_ = duz(html);
        const tipte = !ekranTipteAcik(yol, MAGAZA_TIPI);
        // Tipte kapalı kart kişinin, seçmemişse şubenin dilinde ve ekranın adıyla; para biriminde kapalı kart kişinin dilinde
        const kart = tipte ? tipKapaliMetni(tipliEkran(yol)!, "en").baslik : ekranParaMetin(dil).baslik;
        const beklenen = tipte ? tipliEkran(yol)!.en : ekranAdi(yol, dil);
        if (!sayfa_.includes(kart)) kusur.push(`${yol} ${dil}: kart yok (${kart})`);
        if (basliklar.length !== 1 || basliklar[0] !== beklenen) kusur.push(`${yol} ${dil}: başlık "${basliklar.join('" + "')}", kart "${kart}"`);
        if (bas !== beklenen) kusur.push(`${yol} ${dil}: başlıkta fazlası var: ${bas}`);
        if (dil === "en" && turkceKalanlar((basliklar[0] ?? "").replace("Paraşüt", ""), TURKCE).length) kusur.push(`${yol}: İngilizce başlıkta Türkçe: ${basliklar[0]}`);
      }
    }
    assert.deepEqual(kusur, []);
  });

  test("yurt dışı kafesinde kapalı ekranın başlığı değişmedi", async () => {
    await o.db.update(s.branches).set({ businessType: "kafe" }).where(eq(s.branches.id, KENYA.id));
    try {
      await yonetici("tr", KENYA.id);
      const urunler = duz(await sayfa("/panel/urunler"));
      assert.match(urunler, /^\S.*Ürünler & kârlılık \S/, "başlık açıklamasıyla");
      assert.ok(urunler.includes(ekranParaMetin.tr.baslik));
    } finally {
      await o.db.update(s.branches).set({ businessType: "perakende" }).where(eq(s.branches.id, KENYA.id));
    }
  });
});
