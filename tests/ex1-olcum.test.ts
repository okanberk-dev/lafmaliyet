// EX1 PR 2: ölçüm betiği (scripts/olcum/ex1-fark.ts) başlangıç verisiyle ve kaynak denetimiyle.
//
// 1. Betik hiçbir şey yazmaz: kaynağında yazan SQL deyimi yok, bağlantı salt okur açılır ve doğrulanır, yalnız yerel adrese
//    bağlanır (canlı adres reddedilir).
// 2. Başlangıç verisinde (tests/fixtures/baslangic) beklenen farklar çıkar: personel maliyeti bordroyla (tests/bordro.test.ts
//    B9: Eylül 83.117,65 ↔ 85.990,86), kartsız şube-ay POS komisyonunun kuruşa gelmesi (ex1-bulgular H2/T3: Temmuz
//    3.714,7618 → 3.714,76; Eylül 9.195,5372 → 9.195,54; Ekim 6.289,6526 → 6.289,65; Ağustos 10.700 aynı), vat'sız
//    faturalarda paketin KDV'si 0 ↔ purchaseVat.
// 3. Rapor kişi adı yazmaz ("Kişi 1..n").
// Çalıştırma: npx tsx --test tests/ex1-olcum.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import { createModel } from "../src/lib/calc/engine";
import { DEFAULT_PAYROLL_SETTINGS } from "../src/lib/bordro/settings";
import { purchaseVat } from "../src/lib/kdv";
import {
  altKurusluMu,
  duzYuvarla,
  kurusKurali,
  markdownYaz,
  olcumHesapla,
  PARA_ALANLARI,
  SALT_OKUR_BAGLANTI,
  yerelAdresMi,
  type KayitSatiri,
  type OlcumSonucu,
} from "../scripts/olcum/ex1-fark";
import { datasetFromSeed, type SeedData } from "./fixtures/baslangic";

const root = join(__dirname, "..");
const KAYNAK = readFileSync(join(root, "scripts/olcum/ex1-fark.ts"), "utf8");
const data: SeedData = JSON.parse(readFileSync(join(root, "tests/fixtures/baslangic/veri.json"), "utf8"));

describe("ölçüm betiği yazmaz", () => {
  test("kaynağında yazan SQL deyimi yok (INSERT, UPDATE, DELETE, TRUNCATE, DROP, ALTER, CREATE, GRANT, COPY, MERGE)", () => {
    const yasak = /\b(insert|update|delete|truncate|drop|alter|create|grant|revoke|copy|merge)\b/gi;
    assert.deepEqual(KAYNAK.match(yasak) ?? [], []);
  });

  test("taranan her SQL bir SELECT: tablo ve sütun sabit listeden, sorgu şablonu `select … from` ile başlar", () => {
    const sorgular = [...KAYNAK.matchAll(/(?:`|\()(select [^`]*?)(?:`|\))/g)].map((m) => m[1]);
    assert.ok(sorgular.length >= 5, "SELECT sorguları bulunamadı");
    for (const q of sorgular) assert.match(q, /^select /i, q);
    // Dışarıdan gelen değer SQL'e yazılmaz: yalnız sabit listedeki ad ve ifadeler
    assert.ok(PARA_ALANLARI.every(([tablo, sutunlar]) => /^[a-z_]+$/.test(tablo) && sutunlar.every((s) => /^[a-z_]+$/.test(s))));
  });

  test("bağlantı salt okur açılır ve doğrulanır; uygulamanın bağlantı fabrikası kullanılmaz", () => {
    assert.equal(SALT_OKUR_BAGLANTI.default_transaction_read_only, true);
    assert.match(KAYNAK, /connection: \{ \.\.\.SALT_OKUR_BAGLANTI \}/);
    assert.match(KAYNAK, /show transaction_read_only/);
    assert.match(KAYNAK, /saltOkur !== "on"/);
    // createDb / getDb yazmaya açık bir bağlantı kurabilir; betik kendi salt okur istemcisini genel değişkene koyar
    assert.doesNotMatch(KAYNAK, /\bcreateDb\(/);
    assert.doesNotMatch(KAYNAK, /\bgetDb\(/);
  });

  test("yalnız yerel adrese bağlanır: canlı (Neon) ve uzak adresler reddedilir", () => {
    for (const ok of ["postgres://localhost/lm_ex1_olcum", "postgres://kullanici@127.0.0.1:5432/lm", "postgresql://localhost:5432/x", "postgres://[::1]/x"]) {
      assert.equal(yerelAdresMi(ok), true, ok);
    }
    for (const kotu of [
      "",
      "yok",
      "postgres://u:p@ep-cool-name-123456.eu-central-1.aws.neon.tech/neondb",
      "postgres://u:p@ep-cool-name-123456-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require",
      "postgres://localhost.evil.com/x",
      "postgres://10.0.0.5/x",
      "postgres:///lm?host=/tmp",
      "https://localhost/x",
    ]) {
      assert.equal(yerelAdresMi(kotu), false, kotu);
    }
  });
});

describe("kuruş kuralı (ölçümün kendi hesabı)", () => {
  test("yarım kuruş sıfırdan uzağa; düz Math.round'dan ayrıldığı yerler", () => {
    assert.equal(duzYuvarla(1.005), 1);
    assert.equal(kurusKurali(1.005), 1.01);
    assert.equal(duzYuvarla(0.285), 0.28);
    assert.equal(kurusKurali(0.285), 0.29);
    assert.equal(duzYuvarla(-0.125), -0.12);
    assert.equal(kurusKurali(-0.125), -0.13);
    assert.equal(Object.is(kurusKurali(-0.001), 0), true, "−0 sıfıra çevrilir");
    assert.equal(kurusKurali(2.5), 2.5);
    assert.equal(kurusKurali(1234567.895), 1234567.9, "1 milyon ₺ üstünde göreli tolerans");
    assert.equal(altKurusluMu(10.25), false);
    assert.equal(altKurusluMu(3714.7618), true);
  });
});

describe("başlangıç verisiyle ölçüm", () => {
  const ds = { ...datasetFromSeed(data), currentMonth: "2026-10" };
  const model = createModel(ds);
  const kayitlar: KayitSatiri[] = [
    { tablo: "invoices", alan: "amount", ay: "2026-08", deger: 1.005 },
    { tablo: "invoices", alan: "amount", ay: "2026-08", deger: 10.25 },
    { tablo: "invoices", alan: "payable", ay: "2026-09", deger: -0.125 },
    { tablo: "expense_entries", alan: "amount", ay: "2026-09", deger: 0.285 },
    { tablo: "fixed_expenses", alan: "amount", ay: null, deger: 5000 },
  ];
  const sonuc: OlcumSonucu = olcumHesapla({ model, bordroAyarlari: DEFAULT_PAYROLL_SETTINGS, kapaliAylar: new Set(["2026-08"]), kayitlar });
  const ayNo = (ay: string) => sonuc.aylar.indexOf(ay);

  test("aylar başlangıç verisinin ayları; ölçümün kendi sağlaması tutuyor", () => {
    assert.deepEqual(sonuc.aylar.slice(0, 4), ["2026-07", "2026-08", "2026-09", "2026-10"]);
    for (const m of sonuc.kurus) assert.deepEqual(m.tutarsiz, [], m.ay);
  });

  test("H1: Eylül'de iki eş kişi (30.000 net): Kişi 1 ve Kişi 2, her birinin farkı 1.436,61; ay farkı 2.873,21", () => {
    const eylul = sonuc.personel[ayNo("2026-09")];
    assert.deepEqual(eylul.kisiler.map((k) => k.kisi), ["Kişi 1", "Kişi 2"]);
    const kurus2 = (v: number) => Math.round(v * 100) / 100;
    for (const k of eylul.kisiler) {
      assert.equal(kurus2(k.ggMaliyet), 41_558.82);
      assert.equal(kurus2(k.bordroMaliyet!), 42_995.43);
      assert.equal(kurus2(k.fark!), 1_436.61);
    }
    assert.equal(kurus2(eylul.fark!), 2_873.21);
    assert.ok(Math.abs(eylul.etki! - eylul.fark! * eylul.oran) < 1e-9, "kâra etki = fark × gün oranı");
    // Eylül tam ay (oran 1): Gelir-gider'in personel bölümü iki kişinin maaş + işveren payından fazla olabilir (sabit gider kalemleri)
    assert.equal(eylul.oran, 1);
  });

  test("H1: B9 ile aynı rakam: Eylül bordro maliyeti 85.990,86, Gelir-gider maaş + işveren payı 83.117,65", () => {
    const eylul = sonuc.personel[ayNo("2026-09")];
    const pm = model.pnlMonth("2026-09");
    const net = pm.cells.get("personnel:net")!.value!;
    const isveren = pm.cells.get("personnel:employer")!.value!;
    assert.equal(Math.round((net + isveren) * 100) / 100, 83_117.65);
    assert.equal(Math.round(eylul.bordroToplam! * 100) / 100, 85_990.86);
    assert.equal(Math.round((eylul.bordroToplam! - (net + isveren)) * 100) / 100, 2_873.21);
    // Kişi başı toplam, ay toplamının yarısı (iki eş kişi)
    assert.equal(eylul.kisiler[0].ggMaliyet, eylul.kisiler[1].ggMaliyet);
  });

  test("H2/T3: kartsız şube-ay POS komisyonu kuruşa gelir (Temmuz −0,0018, Ağustos aynı, Eylül +0,0028, Ekim −0,0026)", () => {
    const fark = (ay: string) => {
      const m = sonuc.kurus[ayNo(ay)];
      return m.posV2 - m.posBugun;
    };
    assert.ok(Math.abs(fark("2026-07") - -0.0018) < 5e-5, `Temmuz ${fark("2026-07")}`);
    assert.ok(Math.abs(fark("2026-08")) < 1e-9, `Ağustos ${fark("2026-08")}`);
    assert.ok(Math.abs(fark("2026-09") - 0.0028) < 5e-5, `Eylül ${fark("2026-09")}`);
    assert.ok(Math.abs(fark("2026-10") - -0.0026) < 5e-5, `Ekim ${fark("2026-10")}`);
    assert.equal(sonuc.kurus[ayNo("2026-09")].posV2, 9_195.54);
    // Kuruş altı fark: hiçbir ayın kârı 0,05 ₺'den fazla kaymaz (alt kuruşlu hücre başına yarım kuruş)
    for (const m of sonuc.kurus) assert.ok(Math.abs(m.karV2 - m.karBugun) < 0.05, `${m.ay} kâr farkı ${m.karV2 - m.karBugun}`);
    for (const m of sonuc.kurus) assert.ok(m.kartsizSube >= 1, `${m.ay}: kasa kartı olmayan ay`);
  });

  test("T3 ek 2: Satışlar komisyonu v2 = Gelir-gider POS komisyonu (Eylül 9.195,54), bugünkü Satışlar 9.457,84; fark kuruş değil", () => {
    const e = sonuc.kurus[ayNo("2026-09")];
    assert.ok(Math.abs(e.satislarBugun! - 9_457.84) < 0.005, `bugün ${e.satislarBugun}`);
    assert.equal(e.satislarV2, e.posV2);
    assert.ok(Math.abs(e.satislarV2! - 9_195.54) < 0.005, `v2 ${e.satislarV2}`);
    assert.ok(Math.abs(e.satislarBugun! - e.satislarV2!) > 100, "ay komisyonu ay başına yüzlerce lira oynar");
    assert.ok(Math.abs(e.satislarYalnizKurus! - e.satislarBugun!) < 0.005, "yalnız kuruşa yuvarlama ayrı sütunda kuruş altı");
  });

  test("H5: kasa raporu olmayan ayda eski kural Ayarlar'daki kartOrani'nı kullanır", () => {
    for (const p of sonuc.planKomisyonu.filter((x) => !x.kasaVar)) {
      assert.equal(p.kartliPay, model.settingsAt(p.ay).kartOrani, p.ay);
      assert.ok(Math.abs(p.eski - p.ciro * p.komisyonOrani * p.kartliPay) < 1e-9);
    }
  });

  test("H3: yuvarlanmış hücrelerin toplamı: bölüm ve gider farkı yalnız kuruş altı, kâr = ciro − gider tamsayı kuruşta", () => {
    for (const m of sonuc.kurus) {
      for (const b of ["mal", "personel", "faturalar", "kira", "genel", "komisyon"] as const) assert.ok(Math.abs(m.bolumV2[b] - m.bolumBugun[b]) < 0.05, `${m.ay} ${b}`);
      assert.ok(Math.abs(m.karV2 * 100 - Math.round(m.karV2 * 100)) < 1e-6, `${m.ay}: v2 kâr kuruş ızgarasında değil`);
      assert.ok(m.altKurusluHucre >= 0);
    }
  });

  test("T5: tohum faturalarının hiçbirinde vat yok: paket KDV'si 0, fark purchaseVat toplamı", () => {
    assert.ok(sonuc.faturaKdv.length >= 4);
    for (const f of sonuc.faturaKdv) {
      assert.equal(f.vatSifir, f.fatura, f.ay);
      assert.equal(f.paketKdv, 0, f.ay);
      assert.equal(f.fark, f.purchaseVat, f.ay);
      const beklenen = (model.invoicesByMonth.get(f.ay) ?? []).reduce((a, i) => a + purchaseVat(i), 0);
      assert.ok(Math.abs(f.purchaseVat - beklenen) < 1e-6, f.ay);
    }
    assert.ok(sonuc.faturaKdv.some((f) => f.fark > 0), "en az bir ayda eksik KDV var");
  });

  test("H4: düz Math.round ile kuruş kuralı ayrılan kayıtlar sayılır; kapalı ay ayrı listelenir", () => {
    const alan = (tablo: string, a: string) => sonuc.kopyaAlanlari.find((x) => x.tablo === tablo && x.alan === a)!;
    assert.deepEqual({ ...alan("invoices", "amount") }, { tablo: "invoices", alan: "amount", kayit: 2, altKurusluKayit: 1, farkliKayit: 1, kurusFarki: 1 });
    assert.equal(alan("invoices", "payable").kurusFarki, -1, "negatif yarım kuruş: düz −0,12, kural −0,13");
    assert.equal(alan("expense_entries", "amount").kurusFarki, 1);
    assert.equal(alan("fixed_expenses", "amount").farkliKayit, 0);
    const ay = (a: string) => sonuc.kopyaAylari.find((x) => x.ay === a)!;
    assert.equal(ay("2026-08").durum, "kapalı/bildirilmiş");
    assert.equal(ay("2026-08").farkliKayit, 1);
    assert.equal(ay("2026-09").durum, "açık");
    assert.equal(ay("—").durum, "tarihsiz");
  });

  test("H10 ve H5 satırları üretilir; H5 en çok son 3 ay", () => {
    assert.deepEqual(sonuc.recete.map((a) => a.ay), ["2026-09"], "tohumda yalnız Eylül'ün satış listesi var");
    for (const a of sonuc.recete) assert.equal(a.eslesmeYok, !(a.eslesenNet > 0));
    assert.deepEqual(sonuc.planKomisyonu.map((p) => p.ay), ["2026-08", "2026-09", "2026-10"], "ciro olan son 3 ay");
    for (const p of sonuc.planKomisyonu) assert.ok(Math.abs(p.gelenParaFarki - (p.eski - p.yeni)) < 1e-9);
  });

  test("rapor: kişi adı yok (Kişi 1..n), kopyanın tarihi ve her başlık yazılı", () => {
    const md = markdownYaz(sonuc, { veritabani: "lm_ornek", sonKasaRaporu: "2026-11-26", uygulananGoc: 109, bordroDonemBasi: "2026-06-25", saltOkur: true });
    for (const s of ds.staff) assert.ok(!md.includes(s.name), `rapor kişi adı yazıyor: ${s.name.slice(0, 1)}…`);
    assert.match(md, /Kişi 1/);
    assert.match(md, /son kasa raporu \*\*2026-11-26\*\*/);
    assert.match(md, /Canlı rakamlar biraz farklı olabilir/);
    for (const baslik of [/## 1\. Personel maliyeti/, /## 2\. Tek kuruş politikası/, /## 3\. Düz Math\.round/, /## 4\. Muhasebe paketinin KDV/, /## 5\. Satış listesi olup/, /## 6\. Nakit planı komisyonu/]) {
      assert.match(md, baslik);
    }
    assert.match(md, /transaction_read_only = on/);
  });
});
