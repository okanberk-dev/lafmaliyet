// Yabancı para birimli şubenin "Dışa aktar" dosyası (PN10; docs/PARA-BICIMI.md › PN10). Türkiye'nin kitabı (./workbook.ts)
// Türk lirası mal maliyeti, reçete, sayım, fatura, bordro ve Türkiye'nin vergisiyle kurulur; yabancı şubede o ekranlar da
// kapalıdır. Bu dosya yalnız o şubede hazır olan ekranların rakamlarını taşır, şubenin para biriminde (para dönüşümü yok):
//
//   Nasıl Okunur · Özet (Genel bakış) · Gelir-Gider YYYY (Gelir-gider) · Satış (Satışlar) · Sabit Giderler (Sabit
//   giderler) · Aylık Harcamalar (Aylık harcamalar)
//
// Saf işlev: veritabanına dokunmaz, girdisini src/app/api/export/route.ts kurar (ekranların okuduğu yoldan). Toplamlar
// tamsayı kuruşta (sumKurus). Hiçbir hücre, biçim ve not Türk lirası işareti taşımaz (tests/yabanci-kart-dosya-db.test.ts).

import ExcelJS from "exceljs";

import type { Dil } from "../../../lib/dil";
import { ortakBicim, paraDilde } from "../../../lib/dil/ortak-bicim";
import { markaAdi, type EpostaMarkasi } from "../../../lib/eposta-marka";
import type { ParaBicimi } from "../../../lib/format";
import { genelBakisHesapMetin } from "../../../lib/genel-bakis-hesap-metin";
import type { YabanciAyOzeti, YabanciYilOzeti } from "../../../lib/mcp/answers/yabanci-ay";
import { kurus, sumKurus } from "../../../lib/money";

import { excelDate, HEADER_ARGB, TOTAL_ARGB } from "./workbook";
import { yabanciKitapMetin } from "./yabanci-kitap-metin";

/** Ekran notu (başlık ve metin): ekranın kendi notunun aynısı */
export interface YabanciNot {
  title: string;
  text: string;
}

export interface YabanciKitapGirdisi {
  /** Şubenin adı */
  sube: string;
  /** Şubenin para birimi (tanınan birim; tanınmayan birimde dosya kurulmaz) */
  para: ParaBicimi;
  ay: string;
  ozet: YabanciAyOzeti;
  yil: YabanciYilOzeti;
  satis: {
    satirlar: { ad: string; adet: number; ciro: number; not: string | null; asilposGun: number | null }[];
    komisyon: { tutar: number; kart: number; oran: number | null } | null;
    not: YabanciNot;
  };
  sabit: {
    kalemler: { ad: string; bolum: string; donem: string; tutar: number; aylik: number; baslangic: string | null; bitis: string | null; not: string | null }[];
    yatirimlar: { ad: string; tutar: number; tarih: string | null; not: string | null }[];
    not: YabanciNot;
  };
  harcamalar: {
    satirlar: { tarih: string; kategori: string; aciklama: string | null; odeme: string | null; tutar: number; not: string | null }[];
    not: YabanciNot;
  };
  /** Dosyanın hazırlandığı an */
  now: Date;
  /** Dosyanın anlattığı şubenin markası (src/lib/eposta-marka.ts › epostaMarkasi); verilmezse kafelerin adı */
  marka?: EpostaMarkasi;
  /** Dosyayı indirenin dili; notlar ve özetler de o dilde verilir. Verilmezse Türkçe */
  dil?: Dil;
  /** Perakende şube: İngilizce kitap mağazada olanı ve olmayanı söyler (docs/DIL.md › Mağazanın sözü) */
  magaza?: boolean;
}

/** Sekmelerin adları (sırasıyla) */
export function yabanciSekmeler(ay: string, dil: Dil = "tr"): string[] {
  const s = yabanciKitapMetin(dil).sekme;
  return [s.kapak, s.ozet, s.yil(ay.slice(0, 4)), s.satis, s.sabit, s.harcama];
}

/** Para hücresinin biçimi: şubenin kesri ve kodu ("#,##0 "KES""); eksi kırmızı */
export function yabanciParaBicimi(para: Pick<ParaBicimi, "kesir" | "kod">): string {
  const sayi = para.kesir > 0 ? `#,##0.${"0".repeat(para.kesir)}` : "#,##0";
  const kod = para.kod.replace(/"/g, "");
  return `${sayi} "${kod}";[Red]-${sayi} "${kod}"`;
}

const DATE = "dd.mm.yyyy";
const QTY = "#,##0.###";
const HEADER_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEADER_ARGB } };
const TOTAL_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: TOTAL_ARGB } };
const TITLE_FONT: Partial<ExcelJS.Font> = { bold: true, size: 14, color: { argb: HEADER_ARGB } };
const SECTION_FONT: Partial<ExcelJS.Font> = { bold: true, color: { argb: "FF64412A" } };
const MUTED_FONT: Partial<ExcelJS.Font> = { color: { argb: "FF71717A" } };

/** Yabancı şubenin dosyası */
export function buildYabanciWorkbook(g: YabanciKitapGirdisi): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  const dil = g.dil ?? "tr";
  const m = yabanciKitapMetin(dil);
  const { num, monthLabel, tarihSaat } = ortakBicim(dil);
  const karAdi = genelBakisHesapMetin(dil).karZararKayitliGiderlerle;
  const isletme = markaAdi(g.marka ?? "laffogato", dil);
  wb.creator = isletme;
  if (g.marka === "asil") wb.title = `${isletme} – ${g.sube}`;
  wb.created = g.now;
  const money = yabanciParaBicimi(g.para);
  const kod = g.para.kod;
  /** Yüzde, en çok `hane` ondalıkla: "%1,5" ya da "1.5%" */
  const yuzde = (v: number, hane: number) => (dil === "en" ? `${num(v, hane)}%` : `%${num(v, hane)}`);
  const [kapakAdi, ozetAdi, yilAdi, satisAdi, sabitAdi, harcamaAdi] = yabanciSekmeler(g.ay, dil);
  const ayAdi = monthLabel(g.ay);

  const sayfa = (ad: string, genislik: number[]) => {
    const ws = wb.addWorksheet(ad);
    ws.columns = genislik.map((width) => ({ width }));
    return ws;
  };
  const baslik = (ws: ExcelJS.Worksheet, metin: string) => {
    const r = ws.addRow([metin]);
    r.font = TITLE_FONT;
    ws.addRow([]);
  };
  const tabloBasi = (ws: ExcelJS.Worksheet, basliklar: string[]) => {
    const r = ws.addRow(basliklar);
    r.eachCell((c) => {
      c.fill = HEADER_FILL;
      c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    });
  };
  const toplam = (r: ExcelJS.Row) => {
    r.eachCell((c) => {
      c.fill = TOTAL_FILL;
      c.font = { bold: true };
    });
  };
  const bicim = (r: ExcelJS.Row, sutunlar: Record<number, string>) => {
    for (const [i, f] of Object.entries(sutunlar)) {
      const c = r.getCell(Number(i));
      if (c.value !== null && c.value !== undefined && c.value !== "") c.numFmt = f;
    }
  };
  const notlar = (ws: ExcelJS.Worksheet, n: YabanciNot, ekler: { baslik: string; satirlar: readonly string[] }[] = []) => {
    ws.addRow([]);
    ws.addRow([n.title]).font = SECTION_FONT;
    ws.addRow([n.text]).font = MUTED_FONT;
    for (const e of ekler) {
      if (!e.satirlar.length) continue;
      ws.addRow([]);
      ws.addRow([e.baslik]).font = SECTION_FONT;
      for (const s of e.satirlar) ws.addRow([s]).font = MUTED_FONT;
    }
  };

  // ---------------------------------------------------------------- Nasıl Okunur
  const kapak = sayfa(kapakAdi, [22, 100]);
  baslik(kapak, m.kapakBasligi(isletme, g.sube));
  for (const [k, v] of [
    [m.donem, ayAdi],
    [m.kapsam, m.kapsamAciklama(g.sube)],
    [m.paraBirimi, m.paraAciklama(kod)],
    [m.hazirlandi, tarihSaat(g.now)],
  ] as const) {
    const r = kapak.addRow([k, v]);
    r.getCell(1).font = { bold: true };
  }
  kapak.addRow([]);
  kapak.addRow([m.sayfalar]).font = SECTION_FONT;
  for (const [ad, ne] of [
    [ozetAdi, m.ne.ozet],
    [yilAdi, m.ne.yil],
    [satisAdi, m.ne.satis],
    [sabitAdi, m.ne.sabit],
    [harcamaAdi, m.ne.harcama],
  ] as const) {
    kapak.addRow([ad, ne]);
  }
  kapak.addRow([]);
  kapak.addRow([g.magaza ? m.olmayanlarMagaza : m.olmayanlar]).font = MUTED_FONT;

  // ---------------------------------------------------------------- Özet
  const ozet = sayfa(ozetAdi, [46, 20, 60]);
  baslik(ozet, m.sekmeBasligi(ozetAdi, ayAdi, g.sube));
  tabloBasi(ozet, [m.kalem, m.tutar, m.aciklama]);
  const o = g.ozet.gerceklesen;
  if (o) {
    const satir = (ad: string, v: number | null, aciklama: string | null = null) => {
      const r = ozet.addRow([ad, v, aciklama]);
      bicim(r, { 2: money });
      return r;
    };
    satir(m.posCirosu, o.ciroKdvDahil);
    if (o.iade) {
      satir(m.iade(num(o.iade.belge)), -o.iade.tutarKdvDahil);
      satir(m.netCiro, o.netCiroKdvDahil ?? null);
    }
    satir(m.kdvHaricCiro, o.ciroKdvHaric);
    satir(m.kdv, o.kdv);
    satir(m.sabitGiderler, o.sabitGiderler, m.acikGuneGore);
    satir(m.aylikHarcamalar, o.aylikHarcamalar);
    toplam(satir(m.toplamGider, o.toplamGider));
    toplam(satir(karAdi, o.kar, o.karMarjiYuzde !== null ? m.marj(yuzde(o.karMarjiYuzde, 1)) : null));
  } else {
    ozet.addRow([m.ayBos(ayAdi)]);
  }
  if (g.ozet.acikGun !== null) ozet.addRow([m.acikGun, `${num(g.ozet.acikGun)} / ${num(g.ozet.ayinGunSayisi)}`]);
  notlar(ozet, { title: g.ozet.not.baslik, text: g.ozet.not.metin }, [
    { baslik: m.hesap, satirlar: g.ozet.hesap },
    { baslik: m.uyarilar, satirlar: g.ozet.uyarilar },
    { baslik: m.kaynak, satirlar: g.ozet.kaynak },
  ]);

  // ---------------------------------------------------------------- Gelir-Gider YYYY
  const yil = sayfa(yilAdi, [18, 20, 20, 20, 30]);
  baslik(yil, m.yilBasligi(m.sekme.yil(String(g.yil.yil)), g.sube));
  tabloBasi(yil, [m.ay, m.ciro, m.kdvHaricCiro, m.gider, karAdi]);
  const yilBicimi = { 2: money, 3: money, 4: money, 5: money };
  for (const a of g.yil.aylar) bicim(yil.addRow([a.ayAdi, a.ciroKdvDahil, a.ciroKdvHaric, a.gider, a.kar]), yilBicimi);
  const yt = g.yil.toplam;
  const ytSatir = yil.addRow([m.toplam, yt.ciroKdvDahil, yt.ciroKdvHaric, yt.gider, yt.kar]);
  bicim(ytSatir, yilBicimi);
  toplam(ytSatir);
  notlar(yil, { title: g.yil.not.baslik, text: g.yil.not.metin }, [
    { baslik: m.hesap, satirlar: g.yil.hesap },
    { baslik: m.kaynak, satirlar: g.yil.kaynak },
  ]);

  // ---------------------------------------------------------------- Satış
  const satis = sayfa(satisAdi, [40, 12, 20, 18, 40]);
  baslik(satis, m.sekmeBasligi(satisAdi, ayAdi, g.sube));
  tabloBasi(satis, [m.posAdi, m.adet, m.ciro, m.kaynak, m.not]);
  for (const l of g.satis.satirlar) {
    bicim(satis.addRow([l.ad, l.adet, kurus(l.ciro), l.asilposGun !== null ? m.asilposGun(num(l.asilposGun)) : m.elle, l.not]), { 2: QTY, 3: money });
  }
  const stSatir = satis.addRow([m.toplam, g.satis.satirlar.reduce((n, l) => n + l.adet, 0), sumKurus(g.satis.satirlar.map((l) => l.ciro))]);
  bicim(stSatir, { 2: QTY, 3: money });
  toplam(stSatir);
  satis.addRow([]);
  const k = g.satis.komisyon;
  if (k) {
    const r = satis.addRow([m.kartKomisyonu, null, k.tutar, null, m.komisyonHesabi(paraDilde(g.para, dil).tl(k.kart), k.oran !== null ? yuzde(k.oran * 100, 2) : null)]);
    bicim(r, { 3: money });
  } else {
    satis.addRow([m.kartKomisyonu, null, null, null, m.komisyonYok]);
  }
  notlar(satis, g.satis.not);

  // ---------------------------------------------------------------- Sabit Giderler
  const sabit = sayfa(sabitAdi, [34, 24, 12, 18, 18, 12, 12, 40]);
  baslik(sabit, m.sekmeBasligi(sabitAdi, ayAdi, g.sube));
  tabloBasi(sabit, [m.kalem, m.bolum, m.donemi, m.girilenTutar, m.aylikKarsiligi, m.baslangic, m.bitis, m.not]);
  for (const f of g.sabit.kalemler) bicim(sabit.addRow([f.ad, f.bolum, f.donem, f.tutar, kurus(f.aylik), f.baslangic, f.bitis, f.not]), { 4: money, 5: money });
  const sbSatir = sabit.addRow([m.toplam, null, null, null, sumKurus(g.sabit.kalemler.map((f) => f.aylik))]);
  bicim(sbSatir, { 5: money });
  toplam(sbSatir);
  sabit.addRow([]);
  sabit.addRow([m.yatirimlar]).font = SECTION_FONT;
  tabloBasi(sabit, [m.yatirim, m.tutar, m.tarih, m.not]);
  for (const y of g.sabit.yatirimlar) bicim(sabit.addRow([y.ad, y.tutar, y.tarih ? excelDate(y.tarih) : null, y.not]), { 2: money, 3: DATE });
  const yySatir = sabit.addRow([m.toplam, sumKurus(g.sabit.yatirimlar.map((y) => y.tutar))]);
  bicim(yySatir, { 2: money });
  toplam(yySatir);
  notlar(sabit, g.sabit.not);

  // ---------------------------------------------------------------- Aylık Harcamalar
  const harcama = sayfa(harcamaAdi, [12, 28, 40, 16, 18, 40]);
  baslik(harcama, m.sekmeBasligi(harcamaAdi, ayAdi, g.sube));
  tabloBasi(harcama, [m.tarih, m.kategori, m.aciklama, m.odemeSekli, m.tutar, m.not]);
  for (const e of g.harcamalar.satirlar) bicim(harcama.addRow([excelDate(e.tarih), e.kategori, e.aciklama, e.odeme, e.tutar, e.not]), { 1: DATE, 5: money });
  const hSatir = harcama.addRow([m.toplam, null, null, null, sumKurus(g.harcamalar.satirlar.map((e) => e.tutar))]);
  bicim(hSatir, { 5: money });
  toplam(hSatir);
  notlar(harcama, g.harcamalar.not);

  // Dosya Özet'te açılır (Türkiye'nin kitabı gibi)
  wb.views = [{ x: 0, y: 0, width: 20000, height: 12000, firstSheet: 0, activeTab: 1, visibility: "visible" }];
  return wb;
}
