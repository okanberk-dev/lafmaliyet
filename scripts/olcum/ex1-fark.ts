// EX1 PR 2: Excel kalıntısı düzeltmelerinin ay ay rakam etkisi (SALT OKUR ölçüm; plan: lafmaliyet-ekler/ex1-plan.md ›
// "PR 2: Ölçüm").
//
// Bu betik hiçbir şey yazmaz. Yalnız bu bilgisayardaki bir veritabanına bağlanır (localhost / 127.0.0.1 / ::1; başka adres
// reddedilir, canlı veritabanına gitmez), bağlantıyı salt okur açar (başlangıç parametresi
// default_transaction_read_only=on, sonra `show transaction_read_only` ile doğrulanır; "on" değilse durur) ve yalnız
// SELECT çalıştırır. Betikte yazan hiçbir SQL deyimi yoktur: tests/ex1-olcum.test.ts kaynağı bu açıdan da tarar.
//
// Ne ölçer (her ay ve kişi için; kişi adı yazdırılmaz, "Kişi 1..n" ve yalnız tutarlar):
//   1. H1   Gelir-gider/Maaşlar'ın personel maliyeti (staffCost) ile yasal bordro (payrollFromModel; yıl içi kümülatif matrah).
//   2. H2/T3/H3/H7  Tek kuruş politikası (hesap kuralı sürümü 2) uygulansa: banka POS komisyonu, bölüm toplamları, ay kârı,
//                   Satışlar'ın komisyon toplamı; kasadan gelen payın %0,01'e yuvarlanmasının etkisi.
//   3. H4   Düz Math.round(v × 100) / 100 ile planın `kurus` kuralı arasında farklı çıkan kayıt sayısı ve kuruş farkı;
//           kapalı / bildirilmiş aylar ayrı.
//   4. T5   Ayda vat = 0 (ya da geçersiz) faturalar; muhasebe paketinin bugünkü KDV'si (ham `vat`) ile purchaseVat farkı.
//   5. H10  Satış listesi olup reçeteli eşleşmesi olmayan aylar.
//   6. H5   Son 3 ay için nakit planının komisyonu, eski ve yeni kural.
//
// Çalıştırma (kopya şeması canlıdan geride olabilir; kopyanın kopyası göçlerle güncellenir, asıl kopyaya dokunulmaz):
//   createdb -T lm_yedek_prova lm_ex1_olcum
//   DATABASE_URL=postgres://localhost/lm_ex1_olcum npm run db:migrate
//   DATABASE_URL=postgres://localhost/lm_ex1_olcum npx tsx scripts/olcum/ex1-fark.ts
// Çıktı stdout'a markdown yazar. Kopyanın tarihi (son kasa raporu) çıktının başında yazılıdır: canlı rakamlar biraz farklı
// olabilir. Saf hesap (`olcumHesapla`) veritabanından bağımsızdır ve tohum verisiyle sınanır.

import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { Model } from "../../src/lib/calc/engine";
import { payrollFromModel } from "../../src/lib/bordro/payroll";
import type { PayrollSettings } from "../../src/lib/bordro/settings";
import { purchaseVat } from "../../src/lib/kdv";
import { panelAdresi } from "../../src/server/db/adres";

// ---------------------------------------------------------------------------- Yuvarlama kuralları (ölçüm için yerel)

/**
 * Planın tek kuruş kuralı (ex1-plan.md §1): kuruşa, yarım kuruş sıfırdan uzağa; kayan nokta toleransı
 * max(1e-6, a × 1e-14), a = |v| × 100 (1 milyon ₺ altında bordronun r2'siyle aynı); −0 → 0. Ölçüm için burada yerel; kural
 * src/lib/money.ts'e taşınınca (PR 7) betik oradan alır.
 */
export function kurusKurali(v: number): number {
  if (!Number.isFinite(v)) return v;
  const a = Math.abs(v) * 100;
  const tol = Math.max(1e-6, a * 1e-14);
  const r = Math.round(a + tol) / 100;
  return v < 0 && r !== 0 ? -r : 0 + r;
}

/** Bugün koddaki yaygın kopya: düz Math.round (yarım kuruş eşitliklerinde kayan nokta yüzünden aşağı düşer; negatifte +∞'a) */
export const duzYuvarla = (v: number): number => Math.round(v * 100) / 100;

/** Değer kuruş ızgarasının dışında mı (üçüncü ondalık basamağı var) */
export const altKurusluMu = (v: number): boolean => Math.abs(v * 100 - Math.round(v * 100)) > 1e-6;

/** Tamsayı kuruş (−0 sıfıra çevrilir) */
const kurusTam = (v: number): number => Math.round(v * 100) + 0;

// ---------------------------------------------------------------------------- Girdi ve sonuç türleri

/** Veritabanından taranan bir para alanı değeri (H4) */
export interface KayitSatiri {
  tablo: string;
  alan: string;
  /** "YYYY-MM" ya da tarihsiz kayıt için null */
  ay: string | null;
  deger: number;
}

export interface OlcumGirdisi {
  /** "Tümü" modeli */
  model: Model;
  /**
   * Şube şube modeller (her biri tek şube görünümü): banka POS komisyonu şube şube kuruşa gelir. Verilmezse Tümü tek şube
   * sayılır (tohum verisi)
   */
  subeModelleri?: readonly Model[];
  bordroAyarlari: Pick<PayrollSettings, "periodStart" | "minWageSupport" | "overrides">;
  /** Kapalı (donem.kapali) ve bildirilmiş (tax_filings) aylar */
  kapaliAylar: ReadonlySet<string>;
  kayitlar: readonly KayitSatiri[];
}

export interface KisiSatiri {
  kisi: string;
  tur: "tam zamanlı" | "part-time";
  net: number;
  ggMaliyet: number;
  bordroMaliyet: number | null;
  fark: number | null;
}

export interface PersonelAy {
  ay: string;
  /** Ayın gün oranı (Gelir-gider personel kalemlerini bununla oranlar) */
  oran: number;
  kisiler: KisiSatiri[];
  ggToplam: number;
  bordroToplam: number | null;
  fark: number | null;
  /** Gelir-gider'in personel bölümü (oranlı) ve fark × oran: bordroya geçilse ay kârının alacağı tutar */
  ggBolum: number;
  etki: number | null;
}

export type Bolum = "mal" | "personel" | "faturalar" | "kira" | "genel" | "komisyon";

export interface KurusAy {
  ay: string;
  posBugun: number;
  posV2: number;
  /** Hücre toplamları motorun toplamını tutmadıysa nedenleri (ölçümün kendi sağlaması) */
  tutarsiz: string[];
  bolumBugun: Record<Bolum, number>;
  bolumV2: Record<Bolum, number>;
  giderBugun: number;
  giderV2: number;
  karBugun: number;
  karV2: number;
  altKurusluHucre: number;
  satislarBugun: number | null;
  /** Sürüm 2 (plan, PR 9): ay komisyonu dagit ile satırlara bölünür, Satışlar komisyonu = Gelir-gider POS komisyonu (posV2) */
  satislarV2: number | null;
  /** Yalnız bugünkü Satışlar tutarının kuruşa yuvarlanması (kural değişmeden) */
  satislarYalnizKurus: number | null;
  /** Gelir-gider POS komisyonu ile Satışlar'ın komisyon toplamı (iki sayfa tutuyor mu); Satışlar'ın − Gelir-gider'in */
  ggSatislarFarki: number | null;
  /** Kasadan gelen payın %0,01'e yuvarlanmasının kartsız (eski formül) şube-aylardaki komisyon etkisi (tam pay − yuvarlanmış pay) */
  payYuvarlamaEtkisi: number;
  /** Kasa kartı olmayan şube-ay sayısı (eski formül) */
  kartsizSube: number;
}

export interface KopyaAlan {
  tablo: string;
  alan: string;
  kayit: number;
  altKurusluKayit: number;
  farkliKayit: number;
  kurusFarki: number;
}

export interface KopyaAy {
  ay: string;
  durum: "kapalı/bildirilmiş" | "açık" | "tarihsiz";
  kayit: number;
  altKurusluKayit: number;
  farkliKayit: number;
  kurusFarki: number;
}

export interface HucreAy {
  ay: string;
  kaynak: "Gelir-gider hücreleri" | "Satışlar satırları";
  deger: number;
  altKurusluDeger: number;
  farkliDeger: number;
  kurusFarki: number;
}

export interface ToplamKopyasi {
  ay: string;
  alan: string;
  toplam: number;
  duz: number;
  kurus: number;
  fark: boolean;
}

export interface FaturaKdvAy {
  ay: string;
  fatura: number;
  vatSifir: number;
  vatGecersiz: number;
  paketKdv: number;
  purchaseVat: number;
  fark: number;
}

export interface ReceteAy {
  ay: string;
  satir: number;
  net: number;
  eslesenNet: number;
  eslesmeYok: boolean;
  bugunMaliyet: number;
  tahminiEksikMaliyet: number | null;
}

export interface PlanKomisyonAy {
  ay: string;
  ciro: number;
  kartliPay: number;
  komisyonOrani: number;
  eski: number;
  yeni: number;
  /** Plan eski kuralla yeniye göre bu kadar eksik (+) ya da fazla (−) komisyon düşer: yeni gelen para − eski gelen para */
  gelenParaFarki: number;
  kasaVar: boolean;
}

export interface OlcumSonucu {
  aylar: string[];
  personel: PersonelAy[];
  kurus: KurusAy[];
  kopyaAlanlari: KopyaAlan[];
  kopyaAylari: KopyaAy[];
  hucreler: HucreAy[];
  toplamlar: ToplamKopyasi[];
  faturaKdv: FaturaKdvAy[];
  recete: ReceteAy[];
  planKomisyonu: PlanKomisyonAy[];
}

// ---------------------------------------------------------------------------- Ölçüm (saf; veritabanı yok)

const BOLUMLER: readonly Bolum[] = ["mal", "personel", "faturalar", "kira", "genel", "komisyon"];
const GIDER_BOLUMLERI = ["personel", "faturalar", "kira", "genel", "komisyon"] as const;

const topla = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);
const sifirlar = (): Record<Bolum, number> => ({ mal: 0, personel: 0, faturalar: 0, kira: 0, genel: 0, komisyon: 0 });

/** Ölçülecek aylar: ay kaydı ya da satış listesi olan aylar, sıralı */
function ayListesi(model: Model): string[] {
  return [...new Set([...model.monthInfo.keys(), ...model.salesMonths])].sort();
}

/** H1: kişi × ay personel maliyeti, Gelir-gider ve yasal bordro */
function personelOlc(model: Model, ayar: OlcumGirdisi["bordroAyarlari"], aylar: string[]): PersonelAy[] {
  const kisiNo = new Map(model.ds.staff.map((s, i) => [s.id, `Kişi ${i + 1}`]));
  const yillar = [...new Set(aylar.map((a) => Number(a.slice(0, 4))))];
  const bordro = new Map(yillar.flatMap((y) => [...payrollFromModel(model, y, ayar)]));
  return aylar.map((ay) => {
    const pm = model.pnlMonth(ay);
    const pb = bordro.get(ay);
    const kisiler = model
      .personnelFor(ay)
      .rows.map((r): KisiSatiri => {
        const b = pb?.people.find((p) => p.staffId === r.staff.id) ?? null;
        return {
          kisi: kisiNo.get(r.staff.id) ?? `Kişi #${r.staff.id}`,
          tur: r.staff.kind === "part_time" ? "part-time" : "tam zamanlı",
          net: r.staff.netSalary,
          ggMaliyet: r.total,
          bordroMaliyet: b ? b.cost : null,
          fark: b ? b.cost - r.total : null,
        };
      })
      .sort((a, b) => a.kisi.localeCompare(b.kisi, "tr", { numeric: true }));
    const ggToplam = topla(kisiler.map((k) => k.ggMaliyet));
    const bordroVar = kisiler.length > 0 && kisiler.every((k) => k.bordroMaliyet !== null);
    const bordroToplam = bordroVar ? topla(kisiler.map((k) => k.bordroMaliyet!)) : null;
    const fark = bordroToplam === null ? null : bordroToplam - ggToplam;
    return { ay, oran: pm.ratio, kisiler, ggToplam, bordroToplam, fark, ggBolum: pm.sections.personel, etki: fark === null ? null : fark * pm.ratio };
  });
}

/**
 * H2/T3/H3/H7: sürüm 2 (tek kuruş politikası) uygulansa. Hücre hücre: elle girilmiş değer olduğu gibi kalır, hesaplanan her
 * hücre kuruşa gelir; banka POS komisyonu şube-ay parçası kuruşa gelir; bölüm toplamları yuvarlanmış hücrelerden tamsayı
 * kuruşta toplanır; ay kârı = yuvarlanmış ciro − yuvarlanmış giderler. Ölçümün kendi sağlaması: yuvarlanmamış hücrelerin
 * bölüm toplamı motorun bölümünü tutmalı, tutmazsa `tutarsiz`a yazılır.
 */
function kurusOlc(model: Model, subeler: readonly Model[], aylar: string[]): KurusAy[] {
  return aylar.map((ay) => {
    const pm = model.pnlMonth(ay);
    const tanim = new Map(model.pnlRowDefs([ay]).map((d) => [d.key, d]));
    const tutarsiz: string[] = [];

    // Banka POS komisyonu: şube-ay parçaları kuruşa (kasa kartlı olan zaten kuruşta, kartsız olan bugün ham)
    const posHucre = pm.cells.get("commission:pos");
    const posBugun = posHucre?.value ?? 0;
    let posV2 = posBugun;
    if (posHucre && !posHucre.overridden) {
      const parcalar = subeler.map((m) => m.pnlMonth(ay).cells.get("commission:pos")?.computed ?? 0);
      if (Math.abs(topla(parcalar) - (posHucre.computed ?? 0)) > 1e-6) {
        tutarsiz.push("commission:pos: şube modellerinin toplamı Tümü'yü tutmadı, Tümü'nün tutarı kuruşlandı");
        posV2 = kurusKurali(posHucre.computed ?? 0);
      } else posV2 = topla(parcalar.map(kurusKurali));
    }

    // Hücreler → bölümler (ham ve kuruşlanmış, tamsayı kuruşta)
    const ham = sifirlar();
    const yeniKurus = sifirlar();
    let altKurusluHucre = 0;
    let acilis = 0;
    let kapanis = 0;
    let acilisYeni = 0;
    let kapanisYeni = 0;
    let siteYeni = 0;
    for (const [anahtar, hucre] of pm.cells) {
      if (hucre.value === null) continue;
      const v2 = hucre.overridden ? hucre.value : anahtar === "commission:pos" ? posV2 : kurusKurali(hucre.value);
      if (!hucre.overridden && altKurusluMu(hucre.value)) altKurusluHucre++;
      if (anahtar === "stock:opening") {
        acilis = hucre.value;
        acilisYeni = kurusTam(v2);
        continue;
      }
      if (anahtar === "stock:closing") {
        kapanis = hucre.value;
        kapanisYeni = kurusTam(v2);
        continue;
      }
      if (anahtar.startsWith("site:")) {
        siteYeni += kurusTam(v2);
        continue;
      }
      const d = tanim.get(anahtar);
      const bolum = d?.section as Bolum | undefined;
      if (!d || !bolum || !BOLUMLER.includes(bolum) || d.kind === "info" || d.kind === "ratio" || d.kind === "total") continue;
      ham[bolum] += hucre.value;
      yeniKurus[bolum] += kurusTam(v2);
    }
    for (const b of GIDER_BOLUMLERI) {
      if (Math.abs(ham[b] - pm.sections[b]) > 1e-6) tutarsiz.push(`${b}: hücre toplamı ${ham[b].toFixed(4)} ≠ motorun bölümü ${pm.sections[b].toFixed(4)}`);
    }
    if (Math.abs(ham.mal - pm.purchases) > 1e-6) tutarsiz.push(`mal: hücre toplamı ${ham.mal.toFixed(4)} ≠ motorun alış toplamı ${pm.purchases.toFixed(4)}`);
    if (Math.abs(acilis + pm.purchases - kapanis - pm.cogs) > 1e-6) tutarsiz.push("mal maliyeti: açılış + alınan − kapanış motorun maliyetini tutmadı");

    const cogsYeni = acilisYeni + yeniKurus.mal - kapanisYeni;
    const bolumBugun: Record<Bolum, number> = { mal: pm.purchases, personel: pm.sections.personel, faturalar: pm.sections.faturalar, kira: pm.sections.kira, genel: pm.sections.genel, komisyon: pm.sections.komisyon };
    const bolumV2 = Object.fromEntries(BOLUMLER.map((b) => [b, yeniKurus[b] / 100])) as Record<Bolum, number>;
    const giderV2 = (cogsYeni + topla(GIDER_BOLUMLERI.map((b) => yeniKurus[b]))) / 100;
    const gelirYeni = (pm.revenueNet === null ? 0 : kurusTam(kurusKurali(pm.revenueNet))) + siteYeni;
    const karV2 = gelirYeni / 100 - giderV2;

    // Satışlar: satır komisyonları ay tutarına dağıtılır (en büyük kalan); ay toplamı kuruşa gelir
    const ms = model.monthSales(ay);
    const satirVar = ms.lines.length > 0;

    // H7: kasa kartı olmayan şube-aylarda payın %0,01'e yuvarlanmasının komisyona etkisi
    let payYuvarlamaEtkisi = 0;
    let kartsizSube = 0;
    for (const bm of subeler) {
      if (bm.posCommission(ay) !== null) continue;
      const info = bm.monthInfo.get(ay);
      const ciro = info?.posRevenue ?? 0;
      if (!info || !(ciro > 0)) continue;
      kartsizSube++;
      const pay = bm.bankShareOf(ay);
      const till = info.kasa?.till;
      if (pay.source === "kasa" && pay.split && till && till.posRevenue > 0 && typeof till.card === "number") {
        payYuvarlamaEtkisi += ciro * bm.settingsAt(ay).komisyon * (Math.min(1, till.card / till.posRevenue) - pay.rate);
      }
    }

    return {
      ay,
      posBugun,
      posV2,
      tutarsiz,
      bolumBugun,
      bolumV2,
      giderBugun: pm.expenses,
      giderV2,
      karBugun: pm.profit,
      karV2,
      altKurusluHucre,
      satislarBugun: satirVar ? ms.commission : null,
      satislarV2: satirVar ? posV2 : null,
      satislarYalnizKurus: satirVar ? kurusKurali(ms.commission) : null,
      ggSatislarFarki: satirVar && posHucre ? ms.commission - (posHucre.computed ?? 0) : null,
      payYuvarlamaEtkisi,
      kartsizSube,
    };
  });
}

/** H4: kayıtlarda, Gelir-gider hücrelerinde ve ay toplamlarında düz Math.round ile kuruş kuralının ayrıldığı yerler */
function kopyaOlc(girdi: OlcumGirdisi, aylar: string[]) {
  const fark = (v: number) => kurusTam(kurusKurali(v)) - kurusTam(duzYuvarla(v));
  const alanlar = new Map<string, KopyaAlan>();
  const aylarMap = new Map<string, KopyaAy>();
  for (const k of girdi.kayitlar) {
    const f = fark(k.deger);
    const a = alanlar.get(`${k.tablo}.${k.alan}`) ?? { tablo: k.tablo, alan: k.alan, kayit: 0, altKurusluKayit: 0, farkliKayit: 0, kurusFarki: 0 };
    a.kayit++;
    if (altKurusluMu(k.deger)) a.altKurusluKayit++;
    if (f !== 0) a.farkliKayit++;
    a.kurusFarki += f;
    alanlar.set(`${k.tablo}.${k.alan}`, a);
    const anahtar = k.ay ?? "—";
    const m = aylarMap.get(anahtar) ?? { ay: anahtar, durum: k.ay === null ? "tarihsiz" : girdi.kapaliAylar.has(k.ay) ? "kapalı/bildirilmiş" : "açık", kayit: 0, altKurusluKayit: 0, farkliKayit: 0, kurusFarki: 0 };
    m.kayit++;
    if (altKurusluMu(k.deger)) m.altKurusluKayit++;
    if (f !== 0) m.farkliKayit++;
    m.kurusFarki += f;
    aylarMap.set(anahtar, m);
  }

  const hucreler: HucreAy[] = [];
  for (const ay of aylar) {
    const pm = girdi.model.pnlMonth(ay);
    const g: HucreAy = { ay, kaynak: "Gelir-gider hücreleri", deger: 0, altKurusluDeger: 0, farkliDeger: 0, kurusFarki: 0 };
    for (const h of pm.cells.values()) {
      if (h.value === null || h.overridden) continue;
      g.deger++;
      if (altKurusluMu(h.value)) g.altKurusluDeger++;
      const f = fark(h.value);
      if (f !== 0) g.farkliDeger++;
      g.kurusFarki += f;
    }
    hucreler.push(g);
    const ms = girdi.model.monthSales(ay);
    if (ms.lines.length) {
      const s: HucreAy = { ay, kaynak: "Satışlar satırları", deger: 0, altKurusluDeger: 0, farkliDeger: 0, kurusFarki: 0 };
      for (const l of ms.lines) {
        for (const v of [l.net, l.cost, l.commission]) {
          s.deger++;
          if (altKurusluMu(v)) s.altKurusluDeger++;
          const f = fark(v);
          if (f !== 0) s.farkliDeger++;
          s.kurusFarki += f;
        }
      }
      hucreler.push(s);
    }
  }

  // Okuma anında yeniden hesaplanan ay toplamları (kapanış sağlaması PeriodCheck ve Z özetleri benzeri): toplamın yuvarlaması
  const TOPLANANLAR: [string, string][] = [
    ["invoices", "payable"],
    ["expense_entries", "amount"],
    ["cash_reports", "z_total"],
  ];
  const toplamlar: ToplamKopyasi[] = [];
  for (const [tablo, alan] of TOPLANANLAR) {
    const byAy = new Map<string, number>();
    for (const k of girdi.kayitlar) if (k.tablo === tablo && k.alan === alan && k.ay !== null) byAy.set(k.ay, (byAy.get(k.ay) ?? 0) + k.deger);
    for (const ay of [...byAy.keys()].sort()) {
      const t = byAy.get(ay)!;
      toplamlar.push({ ay, alan: `${tablo}.${alan}`, toplam: t, duz: duzYuvarla(t), kurus: kurusKurali(t), fark: fark(t) !== 0 });
    }
  }

  return {
    kopyaAlanlari: [...alanlar.values()].sort((a, b) => a.tablo.localeCompare(b.tablo) || a.alan.localeCompare(b.alan)),
    kopyaAylari: [...aylarMap.values()].sort((a, b) => a.ay.localeCompare(b.ay)),
    hucreler,
    toplamlar,
  };
}

/** T5: ayda vat = 0 (ya da geçersiz) faturalar; paketin bugünkü KDV'si ile purchaseVat'ın farkı */
function faturaKdvOlc(model: Model): FaturaKdvAy[] {
  return [...model.invoicesByMonth.keys()].sort().map((ay) => {
    const faturalar = model.invoicesByMonth.get(ay) ?? [];
    const vat = (i: { vat?: number | null }) => i.vat ?? 0;
    const paketKdv = topla(faturalar.map(vat));
    const pv = topla(faturalar.map((i) => purchaseVat(i)));
    return {
      ay,
      fatura: faturalar.length,
      vatSifir: faturalar.filter((i) => !(vat(i) > 0)).length,
      vatGecersiz: faturalar.filter((i) => vat(i) > 0 && purchaseVat(i) !== vat(i)).length,
      paketKdv,
      purchaseVat: pv,
      fark: pv - paketKdv,
    };
  });
}

/** H10: satış listesi olup reçeteli eşleşmesi olmayan aylar */
function receteOlc(model: Model): ReceteAy[] {
  const aylar = model.salesMonths;
  return aylar.map((ay) => {
    const ms = model.monthSales(ay);
    const eslesmeYok = !(ms.matchedNet > 0);
    let tahmini: number | null = null;
    if (eslesmeYok) {
      // En yakın reçeteli ayın maliyet oranı (önce önceki ay); oranı olmayan ay tahmin edilemez
      const oranli = aylar.filter((a) => a !== ay && model.monthSales(a).matchedNet > 0);
      const once = oranli.filter((a) => a < ay).at(-1);
      const ref = once ?? oranli.find((a) => a > ay);
      if (ref) tahmini = topla(ms.lines.filter((l) => !l.line.isService).map((l) => l.net)) * model.monthSales(ref).avgCostRatio;
    }
    return { ay, satir: ms.lines.length, net: ms.net, eslesenNet: ms.matchedNet, eslesmeYok, bugunMaliyet: ms.cost, tahminiEksikMaliyet: tahmini };
  });
}

/** H5: son 3 ay için planın komisyonu: eski (Ayarlar'daki tek oran × kartlı pay) ve yeni (şube oranı × banka kartı payı) */
function planKomisyonuOlc(model: Model, aylar: string[]): PlanKomisyonAy[] {
  return aylar
    .filter((ay) => (model.monthInfo.get(ay)?.posRevenue ?? 0) > 0)
    .slice(-3)
    .map((ay) => {
      const ciro = model.monthInfo.get(ay)!.posRevenue ?? 0;
      const kasaVar = model.posCommission(ay) !== null;
      // Plan kasa raporu yeterli değilse (POS ayı yolu) Ayarlar'daki kartOrani'nı kullanır; kasa yolunda payı son raporlardan alır (burada ayın kasa payıyla yaklaşık)
      const kartliPay = kasaVar ? model.cardShareOf(ay).rate : model.settingsAt(ay).kartOrani;
      const komisyonOrani = model.settingsAt(ay).komisyon;
      const eski = ciro * komisyonOrani * kartliPay;
      const yeni = model.pnlMonth(ay).cells.get("commission:pos")?.computed ?? 0;
      return { ay, ciro, kartliPay, komisyonOrani, eski, yeni, gelenParaFarki: eski - yeni, kasaVar };
    });
}

/** Bütün ölçümler; veritabanına dokunmaz (girdi hazır model ve taranmış kayıtlardır) */
export function olcumHesapla(girdi: OlcumGirdisi): OlcumSonucu {
  const aylar = ayListesi(girdi.model);
  const subeler = girdi.subeModelleri?.length ? girdi.subeModelleri : [girdi.model];
  return {
    aylar,
    personel: personelOlc(girdi.model, girdi.bordroAyarlari, aylar),
    kurus: kurusOlc(girdi.model, subeler, aylar),
    ...kopyaOlc(girdi, aylar),
    faturaKdv: faturaKdvOlc(girdi.model),
    recete: receteOlc(girdi.model),
    planKomisyonu: planKomisyonuOlc(girdi.model, aylar),
  };
}

// ---------------------------------------------------------------------------- Markdown

const sayi = (v: number, d = 2) => v.toLocaleString("tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d }).replace("-", "−");
/** İşaretli fark; gösterilen basamakta sıfır olan "0" yazılır */
const fk = (v: number | null, d = 2) => (v === null ? "—" : Math.abs(v) < 0.5 * 10 ** -d ? "0" : `${v > 0 ? "+" : "−"}${sayi(Math.abs(v), d)}`);
const yuzde = (v: number, d = 1) => `%${sayi(v * 100, d)}`;
const AY_ADI = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
const ayYazi = (ay: string) => (/^\d{4}-\d{2}$/.test(ay) ? `${AY_ADI[Number(ay.slice(5)) - 1]} ${ay.slice(0, 4)}` : ay);

function tablo(basliklar: string[], satirlar: (string | number)[][]): string {
  return [`| ${basliklar.join(" | ")} |`, `|${basliklar.map((_, i) => (i === 0 ? "---" : "---:")).join("|")}|`, ...satirlar.map((r) => `| ${r.join(" | ")} |`)].join("\n");
}

export interface RaporBilgisi {
  /** Veritabanının adı (adres, kullanıcı ve parola yazılmaz) */
  veritabani: string;
  /** Kopyadaki son kasa raporunun günü: kopyanın tarihi */
  sonKasaRaporu: string | null;
  uygulananGoc: number | null;
  bordroDonemBasi: string;
  saltOkur: boolean;
}

/** Ölçümü markdown olarak yazar (stdout, PR açıklaması ve ex1-olcum-sonucu.md bunu kullanır) */
export function markdownYaz(r: OlcumSonucu, bilgi: RaporBilgisi): string {
  const out: string[] = [];
  const ekle = (...s: string[]) => out.push(...s);
  const ilk = r.aylar[0];
  const son = r.aylar.at(-1);

  ekle("# EX1 PR 2: Excel kalıntısı düzeltmelerinin ay ay rakam etkisi", "");
  ekle(
    `- Kaynak: yerel canlı kopya \`${bilgi.veritabani}\`; kopyanın son kasa raporu **${bilgi.sonKasaRaporu ?? "yok"}**. Canlı rakamlar biraz farklı olabilir (kopyadan sonra girilen kasa raporu, fatura ve ayar ölçüme girmedi).`,
    `- Salt okur: ${bilgi.saltOkur ? "bağlantı `transaction_read_only = on`, doğrulandı; betikte yazan SQL deyimi yok" : "DOĞRULANMADI"}.${bilgi.uygulananGoc === null ? "" : ` Şemada ${bilgi.uygulananGoc} göç uygulanmış.`}`,
    `- Aylar: ${ilk ? ayYazi(ilk) : "—"} – ${son ? ayYazi(son) : "—"}. Bordro hesap dönemi başı: ${bilgi.bordroDonemBasi}. Kişi adı yazılmaz; kişiler \`Kişi 1..n\` (personel listesinin sırası).`,
    "- Fark = yeni kural − bugünkü rakam (kâr için: yeni kâr − bugünkü kâr). Tutarlar ₺, KDV hariç gider ve ciro (Gelir-gider ile aynı).",
    "",
  );

  // 1. H1
  ekle("## 1. Personel maliyeti: Gelir-gider ve Maaşlar ile yasal bordro (H1)", "");
  ekle(
    "Gelir-gider ve Maaşlar `staffCost` ile netten brütü tek bölmeyle bulur (gelir vergisi, damga, asgari ücret istisnası, PEK sınırı yok). Yasal bordro (`payslipFromNet`) bunları kümülatif matrahla uygular. Aşağıda aynı kişinin aylık TAM-ay maliyeti iki hesapta; fark pozitifse Gelir-gider personel giderini düşük gösteriyor demektir. \"Kâra etki\" = fark × ayın gün oranı (Gelir-gider personeli gün oranıyla alır); kâr bu kadar azalırdı.",
    "",
  );
  for (const m of r.personel) {
    ekle(`**${ayYazi(m.ay)}** (gün oranı ${sayi(m.oran, 3)})`, "");
    ekle(
      tablo(
        ["Kişi", "Tür", "Net maaş", "Gelir-gider maliyeti", "Bordro maliyeti", "Fark", "Fark %"],
        m.kisiler.map((k) => [k.kisi, k.tur, k.tur === "part-time" ? "—" : sayi(k.net), sayi(k.ggMaliyet), k.bordroMaliyet === null ? "—" : sayi(k.bordroMaliyet), fk(k.fark), k.fark === null || !k.ggMaliyet ? "—" : yuzde(k.fark / k.ggMaliyet)]),
      ),
      "",
    );
    ekle(`Ay toplamı: Gelir-gider ${sayi(m.ggToplam)} · bordro ${m.bordroToplam === null ? "—" : sayi(m.bordroToplam)} · **fark ${fk(m.fark)}** · Gelir-gider personel bölümü (oranlı; sabit gider kalemleri dahil) ${sayi(m.ggBolum)} · kâra etki ${fk(m.etki === null ? null : -m.etki)}`, "");
  }
  ekle(
    tablo(
      ["Ay", "Gelir-gider (tam ay)", "Bordro (tam ay)", "Fark", "Kâra etki (oranlı)"],
      r.personel.map((m) => [ayYazi(m.ay), sayi(m.ggToplam), m.bordroToplam === null ? "—" : sayi(m.bordroToplam), fk(m.fark), fk(m.etki === null ? null : -m.etki)]),
    ),
    "",
  );

  // 2. Kuruş politikası
  ekle("## 2. Tek kuruş politikası (sürüm 2): POS komisyonu, bölüm toplamları, ay kârı (H2/T3/H3/H7)", "");
  ekle(
    "Sürüm 2 uygulansaydı: hesaplanan her hücre kuruşa gelir (elle girilmiş olan kalır), banka POS komisyonu şube-ay parçası kuruşa gelir, bölüm toplamları ve ay kârı yuvarlanmış hücrelerden toplanır. Tutarlar 4 ondalıkla (farklar kuruşun altında).",
    "",
  );
  ekle(
    tablo(
      ["Ay", "POS komisyonu bugün", "POS komisyonu v2", "Fark", "Kâr bugün", "Kâr v2", "Kâr farkı", "Alt kuruşlu hücre", "Kartsız şube-ay"],
      r.kurus.map((m) => [ayYazi(m.ay), sayi(m.posBugun, 4), sayi(m.posV2, 4), fk(m.posV2 - m.posBugun, 4), sayi(m.karBugun, 4), sayi(m.karV2, 4), fk(m.karV2 - m.karBugun, 4), m.altKurusluHucre, m.kartsizSube]),
    ),
    "",
  );
  ekle("Bölüm toplamı farkları (v2 − bugün):", "");
  ekle(
    tablo(
      ["Ay", "Mal alışı", "Personel", "Fatura", "Kira", "Genel", "Komisyon", "Gider toplamı"],
      r.kurus.map((m) => [ayYazi(m.ay), ...BOLUMLER.map((b) => fk(m.bolumV2[b] - m.bolumBugun[b], 4)), fk(m.giderV2 - m.giderBugun, 4)]),
    ),
    "",
  );
  ekle("Satışlar ve H7. Planın kuralıyla (PR 9) Satışlar komisyonu, Gelir-gider'in POS komisyonuna eşit olur (ay tutarı satırlara dağıtılır); bu yüzden Satışlar ekranında komisyon ve brüt kâr kuruş değil, Satışlar formülü ile Gelir-gider arasındaki farkın tamamı kadar oynar. Son sütun yalnız kuruşa yuvarlamanın payıdır (kural değişmeden). H7: kasadan gelen payın %0,01'e yuvarlanması:", "");
  ekle(
    tablo(
      ["Ay", "Satışlar komisyon toplamı bugün", "v2 (= Gelir-gider POS komisyonu)", "Satışlar komisyonu farkı", "Satışlar brüt kâr değişimi", "Yalnız kuruşa yuvarlama farkı", "H7: tam pay etkisi (kartsız şube-ay)"],
      r.kurus.map((m) => [ayYazi(m.ay), m.satislarBugun === null ? "—" : sayi(m.satislarBugun, 2), m.satislarV2 === null ? "—" : sayi(m.satislarV2, 2), m.satislarBugun === null || m.satislarV2 === null ? "—" : fk(m.satislarV2 - m.satislarBugun, 2), m.satislarBugun === null || m.satislarV2 === null ? "—" : fk(m.satislarBugun - m.satislarV2, 2), m.satislarBugun === null || m.satislarYalnizKurus === null ? "—" : fk(m.satislarYalnizKurus - m.satislarBugun, 4), fk(m.payYuvarlamaEtkisi, 4)]),
    ),
    "",
  );
  const maxKar = Math.max(0, ...r.kurus.map((m) => Math.abs(m.karV2 - m.karBugun)));
  ekle(`En büyük aylık kâr farkı: ${sayi(maxKar, 4)} ₺.`, "");
  const uyarilar = r.kurus.flatMap((m) => m.tutarsiz.map((t) => `${ayYazi(m.ay)}: ${t}`));
  if (uyarilar.length) ekle("Ölçümün kendi sağlaması TUTMADI (bu ayların v2 rakamlarına güvenmeyin):", "", ...uyarilar.map((u) => `- ${u}`), "");

  // 3. H4
  ekle("## 3. Düz Math.round ile kuruş kuralı arasındaki fark: kayıtlar (H4)", "");
  const kayitToplam = topla(r.kopyaAlanlari.map((a) => a.kayit));
  const farkliToplam = topla(r.kopyaAlanlari.map((a) => a.farkliKayit));
  ekle(
    `Taranan saklanan para alanı değeri: ${sayi(kayitToplam, 0)}; bunlardan düz \`Math.round(v × 100) / 100\` ile kuruş kuralı farklı sonuç verenler: **${sayi(farkliToplam, 0)}** (toplam fark ${fk(topla(r.kopyaAlanlari.map((a) => a.kurusFarki)), 0)} kuruş). Yarım kuruş eşitliği (x,xx5) olmayan değerde iki kural aynıdır.`,
    "",
  );
  const farkliAlan = r.kopyaAlanlari.filter((a) => a.farkliKayit > 0 || a.altKurusluKayit > 0);
  if (farkliAlan.length) {
    ekle(
      tablo(
        ["Tablo.alan", "Kayıt", "Alt kuruşlu kayıt", "Farklı kayıt", "Fark (kuruş)"],
        farkliAlan.map((a) => [`${a.tablo}.${a.alan}`, a.kayit, a.altKurusluKayit, a.farkliKayit, fk(a.kurusFarki, 0)]),
      ),
      "",
    );
  }
  ekle(`Alt kuruşlu değeri olmayan ve iki kuralın aynı çıktığı alan sayısı: ${r.kopyaAlanlari.length - farkliAlan.length}.`, "");
  const kapaliAy = r.kopyaAylari.filter((a) => a.durum === "kapalı/bildirilmiş");
  ekle("Aya göre (kayıt tarihinin ayı):", "");
  ekle(
    tablo(
      ["Ay", "Durum", "Kayıt", "Alt kuruşlu", "Farklı kayıt", "Fark (kuruş)"],
      r.kopyaAylari.map((a) => [a.ay === "—" ? "tarihsiz" : ayYazi(a.ay), a.durum, a.kayit, a.altKurusluKayit, a.farkliKayit, fk(a.kurusFarki, 0)]),
    ),
    "",
  );
  ekle(kapaliAy.length ? `Kapalı / bildirilmiş aylar: ${kapaliAy.map((a) => ayYazi(a.ay)).join(", ")}; bunların farklı kayıt sayısı ${topla(kapaliAy.map((a) => a.farkliKayit))}.` : "Bu kopyada kapalı dönem (donem.kapali) ya da bildirim (tax_filings) kaydı yok: kapalı / bildirilmiş ay ayrımı boş. Canlıda kapanış ve bildirim varsa betik aynı tablolarda ayırır.", "");
  ekle("Hesaplanan değerler (okuma anında üretilenler; kayıt değil):", "");
  ekle(
    tablo(
      ["Ay", "Kaynak", "Değer", "Alt kuruşlu", "Farklı", "Fark (kuruş)"],
      r.hucreler.map((h) => [ayYazi(h.ay), h.kaynak, h.deger, h.altKurusluDeger, h.farkliDeger, fk(h.kurusFarki, 0)]),
    ),
    "",
  );
  const toplamFarkli = r.toplamlar.filter((t) => t.fark);
  ekle(`Ay toplamlarının yuvarlaması (fatura ödenecek, harcama, Z; kapanış sağlamasındaki gibi toplam yuvarlanır): ${r.toplamlar.length} toplamdan ${toplamFarkli.length} tanesinde iki kural ayrılıyor${toplamFarkli.length ? ": " + toplamFarkli.map((t) => `${ayYazi(t.ay)} ${t.alan}`).join(", ") : ""}.`, "");

  // 4. T5
  ekle("## 4. Muhasebe paketinin KDV'si: ham `vat` ile `purchaseVat` (T5 / EX1-V05)", "");
  ekle(
    "Paket faturanın KDV'sini ham `invoices.vat`'tan alır (Özet ve Faturalar sekmesi); çalışma kitabı `purchaseVat`'tan (vat yoksa ya da geçersizse ödenecek − net). \"Geçersiz\": vat > 0 ama net tutarın %20'sini aşıyor, purchaseVat onu yok sayıyor. Fark = purchaseVat − paketin bugünkü KDV'si: paket bu kadar eksik KDV gösteriyor.",
    "",
  );
  ekle(
    tablo(
      ["Ay", "Fatura", "vat = 0", "vat geçersiz", "Paket KDV (bugün)", "purchaseVat toplamı", "Fark"],
      r.faturaKdv.map((f) => [ayYazi(f.ay), f.fatura, f.vatSifir, f.vatGecersiz, sayi(f.paketKdv), sayi(f.purchaseVat), fk(f.fark)]),
    ),
    "",
  );
  ekle(`Toplam: vat = 0 olan ${topla(r.faturaKdv.map((f) => f.vatSifir))} fatura; paket KDV'si toplamda ${fk(topla(r.faturaKdv.map((f) => f.fark)))} ₺ eksik.`, "");

  // 5. H10
  ekle("## 5. Satış listesi olup reçeteli eşleşmesi olmayan aylar (H10)", "");
  const eslesmeyen = r.recete.filter((a) => a.eslesmeYok);
  ekle(eslesmeyen.length ? `Eşleşmesi olmayan ay(lar): **${eslesmeyen.map((a) => ayYazi(a.ay)).join(", ")}**: bu aylarda satırların maliyeti net × 0 = 0 sayılır, brüt kâr şişer.` : "Satış listesi olan her ayda en az bir reçeteli eşleşme var: bu kopyada maliyeti sessizce 0 sayılan ay yok.", "");
  ekle(
    tablo(
      ["Ay", "Satır", "Net satış", "Reçeteli eşleşen net", "Eşleşme", "Bugünkü maliyet", "Tahmini eksik maliyet"],
      r.recete.map((a) => [ayYazi(a.ay), a.satir, sayi(a.net), sayi(a.eslesenNet), a.eslesmeYok ? "YOK" : "var", sayi(a.bugunMaliyet), a.tahminiEksikMaliyet === null ? "—" : sayi(a.tahminiEksikMaliyet)]),
    ),
    "",
  );

  // 6. H5
  ekle("## 6. Nakit planı komisyonu, son 3 ay (H5)", "");
  ekle(
    "Eski kural (plan bugün): ciro × Ayarlar'daki komisyon × kartlı pay (banka + yemek kartı). Yeni kural: Gelir-gider'in banka POS komisyonu (şube oranı × yalnız banka kartı payı; yemek kartı kendi faturasıyla). Kasa raporu olmayan ayda eski kural Ayarlar'daki kart oranını (planın POS ayı yolu) kullanır; kasa raporlu ayda plan payı son 28 günün raporlarından alır, burada ayın kasa payıyla yaklaşık hesaplandı. Fark bu yüzden iki yönden de çıkabilir. Gelen para farkı = yeni gelen para − eski gelen para.",
    "",
  );
  ekle(
    tablo(
      ["Ay", "Ciro (KDV dahil)", "Kartlı pay", "Oran", "Komisyon eski", "Komisyon yeni", "Gelen para farkı", "Kasa kartı"],
      r.planKomisyonu.map((p) => [ayYazi(p.ay), sayi(p.ciro), yuzde(p.kartliPay, 2), yuzde(p.komisyonOrani, 2), sayi(p.eski), sayi(p.yeni), fk(p.gelenParaFarki), p.kasaVar ? "var" : "yok"]),
    ),
    "",
  );

  ekle("## Sınırlar", "");
  ekle(
    "- Ölçüm bugünkü motoru olduğu gibi çalıştırır; yeni kural motora girmedi, sürüm 2 ve 3 ölçümün kendi hesabıdır (hücre hücre kuruşlama, bordro `payrollFromModel`). Gerçek sürümün uygulanışı PR 9 ve 10'da kesinleşir.",
    "- Personel farkı tam ay üzerinden, kâra etkisi ayın gün oranıyla; bir şubenin açılış ayında şubelerin günü farklıysa oranlama kişi kişi yapılır, burada tek oran kullanıldı.",
    "- Bordro, hesap döneminin başından (kişinin ilk ayı) kümülatif matrahla hesaplanır; kişinin daha önceki işverendeki matrahı bilinmez.",
    "- H4 kayıt taraması saklanan para sütunlarını kapsar (fatura, kasa raporu, harcama, elle hücre, sabit gider ve sürümleri, personel, tedarikçi hareketi, satış listesi, vergi kayıtları vb.). Cari bakiye ve Z/KDV özetlerinin ara toplamları ayrı ölçülmedi; ay toplamı yuvarlaması üç temsilci toplamla (fatura ödenecek, harcama, Z) yoklandı.",
    "- Plan komisyonu (H5) aylık ciro üzerinden hesaplandı (planın 28 günlük penceresi değil); büyüklük sırasını gösterir.",
    "",
  );
  return out.join("\n");
}

// ---------------------------------------------------------------------------- Bağlantı güvenliği

/** Adres bu bilgisayardaki bir sunucu mu (localhost, 127.0.0.1, ::1); başka her adres reddedilir */
export function yerelAdresMi(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (!/^postgres(ql)?:$/.test(url.protocol)) return false;
    return ["localhost", "127.0.0.1", "[::1]", "::1"].includes(url.hostname);
  } catch {
    return false;
  }
}

/** Bağlantı başlangıç parametreleri: her işlem salt okur başlar (sunucu yazan deyimi reddeder) */
export const SALT_OKUR_BAGLANTI = { default_transaction_read_only: true, application_name: "ex1-olcum" } as const;

/** Taranacak saklanan para alanları: [tablo, sütunlar, ay ifadesi (kayıt tarihinin ayı; null: tarihsiz)] */
export const PARA_ALANLARI: readonly (readonly [string, readonly string[], string | null])[] = [
  ["invoices", ["amount", "discount", "vat", "payable", "outstanding", "allocated", "ledger_base"], "substr(date, 1, 7)"],
  [
    "cash_reports",
    ["z_total", "card", "meal_card", "cash", "other", "online", "bank_pos", "discounts", "off_revenue", "cash_in", "cash_out", "cash_diff", "counted_cash", "handed_over", "opening_cash", "okc_total", "okc_card", "okc_cash", "okc_meal_card", "okc_other", "okc_outside", "okc_vat_total", "okc_cum_total", "okc_cum_vat"],
    "substr(date, 1, 7)",
  ],
  ["cash_outs", ["amount", "vat"], "substr(date, 1, 7)"],
  ["expense_entries", ["amount", "vat"], "substr(date, 1, 7)"],
  ["pnl_entries", ["amount"], "month"],
  ["fixed_expenses", ["amount", "official_amount"], null],
  ["fixed_expense_versions", ["amount"], "from_month"],
  ["staff", ["net_salary", "extras", "daily_wage"], null],
  ["staff_versions", ["net_salary", "extras", "daily_wage"], "from_month"],
  ["staff_advances", ["amount"], "substr(date, 1, 7)"],
  ["supplier_entries", ["amount"], "substr(date, 1, 7)"],
  ["supplier_allocations", ["amount"], null],
  ["recon_lines", ["amount", "balance"], "substr(date, 1, 7)"],
  ["investments", ["amount"], "substr(date, 1, 7)"],
  ["reminders", ["amount"], "substr(due_date, 1, 7)"],
  ["commission_months", ["sales", "received"], "month"],
  ["months", ["pos_revenue", "discounts", "off_revenue"], "month"],
  ["sales_lines", ["revenue"], "month"],
  ["pos_daily_sales", ["gross", "revenue"], "substr(date, 1, 7)"],
  ["modpos_import_days", ["card", "cash", "discounts", "meal_card", "off_revenue", "online", "other"], "substr(date, 1, 7)"],
  ["tax_filings", ["payable", "stamp"], "period"],
  ["tax_adjustments", ["amount"], "month"],
  ["tax_assets", ["cost"], null],
  ["cash_counts", ["amount"], "substr(date, 1, 7)"],
];

// ---------------------------------------------------------------------------- Çalıştırma (veritabanı)

/** Yerel kopyaya salt okur bağlanır, ölçer ve markdown raporu döner (yazmaz; adres yerel değilse bağlanmadan reddeder) */
export async function olcumuCalistir(url: string): Promise<string> {
  if (!yerelAdresMi(url)) throw new Error("DATABASE_URL bu bilgisayardaki (localhost / 127.0.0.1 / ::1) bir sunucuya işaret etmiyor: ölçüm yalnız yerel kopyaya bağlanır, canlıya asla.");

  // Sunucu kodu Next'in dışında çalışır: "server-only" ve sayfa yenileme taklit edilir (tests/gelir-gider-db.test.ts'teki gibi)
  const require = createRequire(import.meta.url);
  const taklit = (id: string, exports: unknown) => {
    const p = require.resolve(id);
    require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
  };
  taklit("server-only", {});
  taklit("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
  process.env.AUTH_SECRET ||= "olcum-betigi-icin-gecici-ve-kullanilmayan-anahtar-0123456789";

  const postgres = (await import("postgres")).default;
  const { drizzle } = await import("drizzle-orm/postgres-js");
  const dbModulu = await import("../../src/server/db");
  const client = postgres(url, { prepare: false, max: 4, ssl: false, onnotice: () => {}, connection: { ...SALT_OKUR_BAGLANTI } });
  try {
    const [{ transaction_read_only: saltOkur }] = await client<{ transaction_read_only: string }[]>`show transaction_read_only`;
    if (saltOkur !== "on") throw new Error(`Bağlantı salt okur değil (transaction_read_only=${saltOkur}); ölçüm durduruldu.`);
    const [{ db }] = await client<{ db: string }[]>`select current_database() as db`;
    const [{ ok }] = await client<{ ok: boolean }[]>`select to_regclass('public.setting_versions') is not null as ok`;
    if (!ok) throw new Error("Kopyanın şeması geride (setting_versions yok). Kopyanın kopyasını göçlerle güncelleyin: createdb -T <kopya> lm_ex1_olcum; DATABASE_URL=postgres://localhost/lm_ex1_olcum npm run db:migrate");
    const goc = await client<{ n: number }[]>`select count(*)::int as n from drizzle.__drizzle_migrations`.catch(() => []);
    const [{ son }] = await client<{ son: string | null }[]>`select max(date) as son from cash_reports`;

    // Uygulamanın kendi okuyucuları aynı salt okur bağlantıyı kullanır (getDb genel değişkenden okur)
    const veritabani = Object.assign(drizzle(client, { schema: dbModulu.schema }), { $client: client });
    (globalThis as unknown as { __lafDb?: unknown }).__lafDb = veritabani;

    const { loadModel } = await import("../../src/server/data/dataset");
    const { listBranches } = await import("../../src/server/branches");
    const { loadPayrollSettings } = await import("../../src/server/data/bordro");
    const { loadClosedPeriods } = await import("../../src/server/closed-period");
    const { closedMonths } = await import("../../src/lib/closed-period");

    const model = await loadModel({ scope: "hepsi" });
    const subeler = (await listBranches()).filter((b) => b.kind !== "online" && b.active);
    const subeModelleri = await Promise.all(subeler.map((b) => loadModel({ scope: b.id })));
    const bordroAyarlari = await loadPayrollSettings();
    const kapali = new Set(closedMonths(await loadClosedPeriods()));
    for (const f of await client<{ period: string }[]>`select period from tax_filings`) if (/^\d{4}-\d{2}$/.test(f.period)) kapali.add(f.period);

    // Saklanan para alanları (yalnız SELECT; tablo ve sütun adları bu dosyadaki sabit listeden)
    const varOlan = new Set((await client<{ t: string; c: string }[]>`select table_name as t, column_name as c from information_schema.columns where table_schema = 'public'`).map((x) => `${x.t}.${x.c}`));
    const kayitlar: KayitSatiri[] = [];
    for (const [tablo, sutunlar, ayIfadesi] of PARA_ALANLARI) {
      for (const sutun of sutunlar) {
        if (!varOlan.has(`${tablo}.${sutun}`)) continue;
        const ay = ayIfadesi ?? "null::text";
        const satirlar = await client.unsafe<{ ay: string | null; v: number }[]>(`select ${ay} as ay, "${sutun}"::float8 as v from "${tablo}" where "${sutun}" is not null`);
        for (const s of satirlar) kayitlar.push({ tablo, alan: sutun, ay: s.ay && /^\d{4}-\d{2}$/.test(s.ay) ? s.ay : null, deger: Number(s.v) });
      }
    }

    const sonuc = olcumHesapla({ model, subeModelleri, bordroAyarlari, kapaliAylar: kapali, kayitlar });
    return markdownYaz(sonuc, { veritabani: db, sonKasaRaporu: son, uygulananGoc: goc[0]?.n ?? null, bordroDonemBasi: bordroAyarlari.periodStart, saltOkur: saltOkur === "on" });
  } finally {
    await client.end({ timeout: 5 });
  }
}

const girisDosyasi = process.argv[1] ? resolve(process.argv[1]) : "";
if (girisDosyasi === fileURLToPath(import.meta.url)) {
  const url = panelAdresi()?.url;
  (url ? olcumuCalistir(url) : Promise.reject(new Error("DATABASE_URL yok. Örnek: DATABASE_URL=postgres://localhost/lm_ex1_olcum npx tsx scripts/olcum/ex1-fark.ts"))).then(
    (rapor) => {
      process.stdout.write(`${rapor}\n`);
      process.exit(0);
    },
    (e: unknown) => {
      console.error(e instanceof Error ? e.message : e);
      process.exit(1);
    },
  );
}
