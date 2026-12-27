// Raporun dışa aktarılan dosyası (docs/RAPORLAR.md › Dışa aktarma): raporun tablolarını (./tablolar.ts) çalışma kitabına yazar.
// Saf: veritabanına dokunmaz, hesap yapmaz. Sayı sayı kalır, biçimi türünden gelir (tutar raporun para biriminde);
// bilinmeyen değer boş hücredir. Metin her zaman metin hücresidir: "=" ile başlayan ad formüle dönmez (çalışma
// kitabındaki gibi). Testi tests/rapor-dosyasi.test.ts.

import ExcelJS from "exceljs";

import type { Dil } from "../../../../lib/dil";
import { ortakBicim } from "../../../../lib/dil/ortak-bicim";
import { markaAdi, type EpostaMarkasi } from "../../../../lib/eposta-marka";
import type { ParaBicimi } from "../../../../lib/format";
import { ANA_PARA_BIRIMI } from "../../../../lib/sube-tipi";
import { raporDosyaMetin } from "../../../../lib/rapor-dosya-metin";
import { cellWidth, HEADER_ARGB, TOTAL_ARGB } from "../workbook";
import { yabanciParaBicimi } from "../yabanci-kitap";

/** Hücrenin türü: `oran` bir ondalıklı yüzde, `pay` tam yüzde; `miktar` en çok üç ondalık */
export type HucreTuru = "metin" | "miktar" | "para" | "birimFiyat" | "oran" | "pay";
export type RaporHucresi = string | number | null;

export interface RaporTablosu {
  baslik?: string;
  aciklama?: string;
  sutunlar: { ad: string; tur: HucreTuru }[];
  /** `tur`: satırın sayıları sütunun türü yerine bununla (Şube karşılaştırma'nın satırları) */
  satirlar: { hucreler: RaporHucresi[]; tur?: HucreTuru }[];
  toplam?: RaporHucresi[];
  /** Satır yokken yazılan cümle */
  bos?: string;
  notlar?: string[];
}

export interface RaporDosyasi {
  baslik: string;
  /** İlk sayfada başlığın altındaki satırlar: dönem, yöntem, uyarılar */
  ustSatirlar: string[];
  sayfalar: { ad: string; tablolar: RaporTablosu[] }[];
}

const HEADER_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEADER_ARGB } };
const TOTAL_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: TOTAL_ARGB } };
const MUTED: Partial<ExcelJS.Font> = { color: { argb: "FF71717A" } };
/** Sütun genişliğinin sınırları */
const EN_AZ = 10;
const EN_COK = 48;
/** Yatay A4'e küçülmeden sığan sütun eni; bundan uzun açıklama ve not alta iner */
const SAYFA_ENI = 120;

/** Kesirli miktar (kg, L). Tam sayıda kullanılmaz: ondalık ayracı sonda kalır ("5,") */
const KESIRLI_MIKTAR = "#,##0.###";
const kesirli = (v: number) => !Number.isInteger(Math.round(v * 1000) / 1000);

function bicimler(para: ParaBicimi): Record<HucreTuru, string | undefined> {
  const lira = para.birim === ANA_PARA_BIRIMI;
  const birim = lira ? "₺" : para.kod.replace(/"/g, "");
  return {
    metin: undefined,
    miktar: "#,##0",
    para: lira ? '#,##0.00 "₺";[Red]-#,##0.00 "₺"' : yabanciParaBicimi(para),
    birimFiyat: `#,##0.00## "${birim}"`,
    oran: "0.0%",
    pay: "0%",
  };
}

/** Sayfa adı: .xlsx en çok 31 harf alır, bazı işaretleri kabul etmez */
const sayfaAdi = (ad: string) => ad.replace(/[\\/?*[\]:]/g, " ").replace(/\s+/g, " ").trim().slice(0, 31).trim();

export function raporKitabi(d: RaporDosyasi, o: { para: ParaBicimi; marka: EpostaMarkasi; dil: Dil; now: Date }): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = markaAdi(o.marka, o.dil);
  wb.title = d.baslik;
  wb.created = o.now;
  const bicim = bicimler(o.para);
  d.sayfalar.forEach((sayfa, i) => {
    const ws = wb.addWorksheet(sayfaAdi(sayfa.ad), {
      pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });
    ws.addRow([d.baslik]).font = { bold: true, size: 14, color: { argb: HEADER_ARGB } };
    if (i === 0) {
      ws.addRow([raporDosyaMetin(o.dil).hazirlandi(ortakBicim(o.dil).tarihSaat(o.now))]).font = MUTED;
      for (const x of d.ustSatirlar) ws.addRow([x]).font = MUTED;
    }
    for (const t of sayfa.tablolar) tabloYaz(ws, t, bicim);
    uzunlariSar(ws);
  });
  return wb;
}

function tabloYaz(ws: ExcelJS.Worksheet, t: RaporTablosu, bicim: Record<HucreTuru, string | undefined>): void {
  ws.addRow([]);
  if (t.baslik) ws.addRow([t.baslik]).font = { bold: true };
  if (t.aciklama) ws.addRow([t.aciklama]).font = MUTED;
  if (!t.satirlar.length) {
    if (t.bos) ws.addRow([t.bos]).font = MUTED;
  } else {
    const bas = ws.addRow(t.sutunlar.map((s) => s.ad));
    bas.eachCell((c, n) => {
      c.fill = HEADER_FILL;
      c.font = { bold: true, color: { argb: "FFFFFFFF" } };
      if (t.sutunlar[n - 1].tur !== "metin") c.alignment = { horizontal: "right" };
      genislet(ws, c);
    });
    const satir = (hucreler: RaporHucresi[], tur?: HucreTuru) => {
      const r = ws.addRow(hucreler);
      t.sutunlar.forEach((s, n) => {
        const c = r.getCell(n + 1);
        const f = bicim[s.tur === "metin" ? "metin" : (tur ?? s.tur)];
        if (typeof c.value === "number" && f) c.numFmt = f === bicim.miktar && kesirli(c.value) ? KESIRLI_MIKTAR : f;
        // Sayı sütunundaki söz ("ciro yok") sayıların hizasında
        else if (s.tur !== "metin") c.alignment = { horizontal: "right" };
        genislet(ws, c);
      });
      return r;
    };
    for (const s of t.satirlar) satir(s.hucreler, s.tur);
    if (t.toplam) {
      const r = satir(t.toplam);
      t.sutunlar.forEach((_, n) => {
        r.getCell(n + 1).fill = TOTAL_FILL;
        r.getCell(n + 1).font = { bold: true };
      });
    }
  }
  // Notlar tablodan bir satır ayrı: süzgeç ve sıralama tabloyu notsuz seçer
  if (t.notlar?.length && t.satirlar.length) ws.addRow([]);
  for (const x of t.notlar ?? []) ws.addRow([x]).font = MUTED;
}

/** Sütun, tablodaki en geniş hücreye açılır (başlık, açıklama ve not satırları sayılmaz) */
function genislet(ws: ExcelJS.Worksheet, c: ExcelJS.Cell): void {
  const sutun = ws.getColumn(c.col);
  sutun.width = Math.min(Math.max(sutun.width ?? EN_AZ, cellWidth(c) + 2), EN_COK);
}

/**
 * Tek hücreli uzun satır (açıklama, not) sayfanın eninde sarılır: yana taşsaydı yazdırırken bütün sayfa onun enine
 * küçülürdü. Birleşik satırın yüksekliği kendiliğinden artmaz, burada verilir. Sütunların eni belli olunca çağrılır
 */
function uzunlariSar(ws: ExcelJS.Worksheet): void {
  let son = 0;
  for (let en = 0; en < SAYFA_ENI; son++) en += ws.columns?.[son]?.width ?? 9;
  ws.eachRow((r, n) => {
    const uzunluk = String(r.getCell(1).value ?? "").length;
    if (r.cellCount > 1 || uzunluk <= SAYFA_ENI) return;
    ws.mergeCells(n, 1, n, son);
    r.getCell(1).alignment = { wrapText: true, vertical: "top" };
    r.height = Math.ceil(uzunluk / SAYFA_ENI) * 15;
  });
}
