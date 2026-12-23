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

import { MARKA_ADI, type EpostaMarkasi } from "../../../lib/eposta-marka";
import { dateTimeTR, monthLabel, num, type ParaBicimi } from "../../../lib/format";
import type { YabanciAyOzeti, YabanciYilOzeti } from "../../../lib/mcp/answers/yabanci-ay";
import { kurus, sumKurus } from "../../../lib/money";
import { YABANCI_KAR_ETIKETI } from "../../../lib/yabanci-rapor";

import { excelDate, HEADER_ARGB, TOTAL_ARGB } from "./workbook";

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
}

/** Sekmelerin adları (sırasıyla) */
export function yabanciSekmeler(ay: string): string[] {
  return ["Nasıl Okunur", "Özet", `Gelir-Gider ${ay.slice(0, 4)}`, "Satış", "Sabit Giderler", "Aylık Harcamalar"];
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
  const isletme = MARKA_ADI[g.marka ?? "laffogato"];
  wb.creator = isletme;
  if (g.marka === "asil") wb.title = `${isletme} – ${g.sube}`;
  wb.created = g.now;
  const money = yabanciParaBicimi(g.para);
  const kod = g.para.kod;
  const [kapakAdi, ozetAdi, yilAdi, satisAdi, sabitAdi, harcamaAdi] = yabanciSekmeler(g.ay);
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
  baslik(kapak, `${isletme} – ${g.sube} şubesi raporu`);
  for (const [k, v] of [
    ["Dönem", ayAdi],
    ["Kapsam", `${g.sube} şubesi: yalnız bu şubenin satışı, kasası ve giderleri. Öbür şubeler ve işletme geneli kayıtlar bu dosyada yok.`],
    ["Para birimi", `Tutarlar ${kod}; para dönüşümü yok.`],
    ["Hazırlandı", dateTimeTR(g.now)],
  ] as const) {
    const r = kapak.addRow([k, v]);
    r.getCell(1).font = { bold: true };
  }
  kapak.addRow([]);
  kapak.addRow(["Sayfalar"]).font = SECTION_FONT;
  for (const [ad, ne] of [
    [ozetAdi, "Genel bakış'ın rakamları: ciro, KDV hariç ciro, şubenin giderleri ve kayıtlı giderlerle kâr"],
    [yilAdi, "Gelir-gider'in yıl tablosu: ay ay ciro, gider ve kâr"],
    [satisAdi, "Satışlar: ayın satış satırları ve kart komisyonu"],
    [sabitAdi, "Sabit giderler: şubenin kendi kalemleri ve tek seferlik yatırımları"],
    [harcamaAdi, "Aylık harcamalar: ayın harcama kayıtları"],
  ] as const) {
    kapak.addRow([ad, ne]);
  }
  kapak.addRow([]);
  kapak.addRow(["Bu şubede olmayanlar: mal maliyeti, reçete ve ürün kârlılığı, sayım, faturalar ve tedarikçiler, personel ve bordro (ekranlarda da yok)."]).font = MUTED_FONT;

  // ---------------------------------------------------------------- Özet
  const ozet = sayfa(ozetAdi, [46, 20, 60]);
  baslik(ozet, `Özet · ${ayAdi} · ${g.sube}`);
  tabloBasi(ozet, ["Kalem", "Tutar", "Açıklama"]);
  const o = g.ozet.gerceklesen;
  if (o) {
    const satir = (ad: string, v: number | null, aciklama: string | null = null) => {
      const r = ozet.addRow([ad, v, aciklama]);
      bicim(r, { 2: money });
      return r;
    };
    satir("POS cirosu (KDV dahil)", o.ciroKdvDahil);
    if (o.iade) {
      satir(`Önceki gün iadeleri (${num(o.iade.belge)} belge)`, -o.iade.tutarKdvDahil);
      satir("Net ciro (KDV dahil)", o.netCiroKdvDahil ?? null);
    }
    satir("KDV hariç ciro", o.ciroKdvHaric);
    satir("KDV", o.kdv);
    satir("Sabit giderler (şubenin)", o.sabitGiderler, "Açık güne göre");
    satir("Aylık harcamalar", o.aylikHarcamalar);
    toplam(satir("Toplam gider", o.toplamGider));
    toplam(satir(YABANCI_KAR_ETIKETI, o.kar, o.karMarjiYuzde !== null ? `Marj %${num(o.karMarjiYuzde, 1)}` : null));
  } else {
    ozet.addRow([`${ayAdi} için ciro ya da gider yok.`]);
  }
  if (g.ozet.acikGun !== null) ozet.addRow(["Açık gün", `${num(g.ozet.acikGun)} / ${num(g.ozet.ayinGunSayisi)}`]);
  notlar(ozet, { title: g.ozet.not.baslik, text: g.ozet.not.metin }, [
    { baslik: "Hesap", satirlar: g.ozet.hesap },
    { baslik: "Uyarılar", satirlar: g.ozet.uyarilar },
    { baslik: "Kaynak", satirlar: g.ozet.kaynak },
  ]);

  // ---------------------------------------------------------------- Gelir-Gider YYYY
  const yil = sayfa(yilAdi, [18, 20, 20, 20, 30]);
  baslik(yil, `Gelir-Gider ${g.yil.yil} · ${g.sube}`);
  tabloBasi(yil, ["Ay", "Ciro (KDV dahil)", "KDV hariç ciro", "Gider", YABANCI_KAR_ETIKETI]);
  const yilBicimi = { 2: money, 3: money, 4: money, 5: money };
  for (const a of g.yil.aylar) bicim(yil.addRow([a.ayAdi, a.ciroKdvDahil, a.ciroKdvHaric, a.gider, a.kar]), yilBicimi);
  const yt = g.yil.toplam;
  const ytSatir = yil.addRow(["TOPLAM", yt.ciroKdvDahil, yt.ciroKdvHaric, yt.gider, yt.kar]);
  bicim(ytSatir, yilBicimi);
  toplam(ytSatir);
  notlar(yil, { title: g.yil.not.baslik, text: g.yil.not.metin }, [
    { baslik: "Hesap", satirlar: g.yil.hesap },
    { baslik: "Kaynak", satirlar: g.yil.kaynak },
  ]);

  // ---------------------------------------------------------------- Satış
  const satis = sayfa(satisAdi, [40, 12, 20, 18, 40]);
  baslik(satis, `Satış · ${ayAdi} · ${g.sube}`);
  tabloBasi(satis, ["POS adı", "Adet", "Ciro (KDV dahil)", "Kaynak", "Not"]);
  for (const l of g.satis.satirlar) {
    bicim(satis.addRow([l.ad, l.adet, kurus(l.ciro), l.asilposGun !== null ? `AsilPOS · ${num(l.asilposGun)} gün` : "Elle", l.not]), { 2: QTY, 3: money });
  }
  const stSatir = satis.addRow(["TOPLAM", g.satis.satirlar.reduce((n, l) => n + l.adet, 0), sumKurus(g.satis.satirlar.map((l) => l.ciro))]);
  bicim(stSatir, { 2: QTY, 3: money });
  toplam(stSatir);
  satis.addRow([]);
  const k = g.satis.komisyon;
  if (k) {
    const r = satis.addRow(["Kart komisyonu", null, k.tutar, null, `Kart ${g.para.tl(k.kart)}${k.oran !== null ? ` × POS oranı %${num(k.oran * 100, 2)}` : " × şubenin POS oranı"} (Şubeler)`]);
    bicim(r, { 3: money });
  } else {
    satis.addRow(["Kart komisyonu", null, null, null, "Kart tutarı kasa raporlarından alınmadı (ciro ya da kartlı oran elle yazıldı ya da rapor yok)"]);
  }
  notlar(satis, g.satis.not);

  // ---------------------------------------------------------------- Sabit Giderler
  const sabit = sayfa(sabitAdi, [34, 24, 12, 18, 18, 12, 12, 40]);
  baslik(sabit, `Sabit Giderler · ${ayAdi} · ${g.sube}`);
  tabloBasi(sabit, ["Kalem", "Bölüm", "Dönem", "Girilen tutar", "Aylık karşılığı", "Başlangıç", "Bitiş", "Not"]);
  for (const f of g.sabit.kalemler) bicim(sabit.addRow([f.ad, f.bolum, f.donem, f.tutar, kurus(f.aylik), f.baslangic, f.bitis, f.not]), { 4: money, 5: money });
  const sbSatir = sabit.addRow(["TOPLAM", null, null, null, sumKurus(g.sabit.kalemler.map((f) => f.aylik))]);
  bicim(sbSatir, { 5: money });
  toplam(sbSatir);
  sabit.addRow([]);
  sabit.addRow(["Tek seferlik yatırımlar (aylık gidere dahil değil)"]).font = SECTION_FONT;
  tabloBasi(sabit, ["Yatırım", "Tutar", "Tarih", "Not"]);
  for (const y of g.sabit.yatirimlar) bicim(sabit.addRow([y.ad, y.tutar, y.tarih ? excelDate(y.tarih) : null, y.not]), { 2: money, 3: DATE });
  const yySatir = sabit.addRow(["TOPLAM", sumKurus(g.sabit.yatirimlar.map((y) => y.tutar))]);
  bicim(yySatir, { 2: money });
  toplam(yySatir);
  notlar(sabit, g.sabit.not);

  // ---------------------------------------------------------------- Aylık Harcamalar
  const harcama = sayfa(harcamaAdi, [12, 28, 40, 16, 18, 40]);
  baslik(harcama, `Aylık Harcamalar · ${ayAdi} · ${g.sube}`);
  tabloBasi(harcama, ["Tarih", "Kategori", "Açıklama", "Ödeme şekli", "Tutar", "Not"]);
  for (const e of g.harcamalar.satirlar) bicim(harcama.addRow([excelDate(e.tarih), e.kategori, e.aciklama, e.odeme, e.tutar, e.not]), { 1: DATE, 5: money });
  const hSatir = harcama.addRow(["TOPLAM", null, null, null, sumKurus(g.harcamalar.satirlar.map((e) => e.tutar))]);
  bicim(hSatir, { 5: money });
  toplam(hSatir);
  notlar(harcama, g.harcamalar.not);

  // Dosya Özet'te açılır (Türkiye'nin kitabı gibi)
  wb.views = [{ x: 0, y: 0, width: 20000, height: 12000, firstSheet: 0, activeTab: 1, visibility: "visible" }];
  return wb;
}
