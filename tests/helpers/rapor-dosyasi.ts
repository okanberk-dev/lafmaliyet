// Raporların indirilen dosyasını ekranla karşılaştıran yardımcılar (tests/rapor-dosyasi-db.test.ts): ekranın çizdiği
// tablolar metin olarak, dosyanın tabloları hücre olarak okunur. Dosyanın tablosu, başlık satırının dolgusundan tanınır.

import ExcelJS from "exceljs";

import { HEADER_ARGB } from "../../src/app/api/export/workbook";
import { metin } from "./sunucu-cizimi";

export interface EkranTablosu {
  sutunlar: string[];
  satirlar: string[][];
}

const yalin = (html: string) => metin(html).replace(/[●▲]/g, "").replace(/\s+/g, " ").trim();

/** Ekranın tabloları (sırasıyla); hücre metni tek boşluklu */
export function ekranTablolari(html: string): EkranTablosu[] {
  return [...html.matchAll(/<table[\s\S]*?<\/table>/g)].map(([t]) => {
    const satirlar = [...t.matchAll(/<tr[\s\S]*?<\/tr>/g)].map(([r]) => [...r.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((c) => yalin(c[1])));
    return { sutunlar: satirlar[0], satirlar: satirlar.slice(1) };
  });
}

export interface DosyaTablosu {
  sayfa: string;
  sutunlar: string[];
  satirlar: ExcelJS.Cell[][];
}

const baslikSatiri = (r: ExcelJS.Row) => (r.getCell(1).fill as ExcelJS.FillPattern | undefined)?.fgColor?.argb === HEADER_ARGB;

/** Dosyanın tabloları: başlık satırından ilk boş satıra kadar */
export function dosyaTablolari(wb: ExcelJS.Workbook): DosyaTablosu[] {
  const out: DosyaTablosu[] = [];
  for (const ws of wb.worksheets) {
    for (let i = 1; i <= ws.rowCount; i++) {
      const bas = ws.getRow(i);
      if (!baslikSatiri(bas)) continue;
      const sutunlar: string[] = [];
      for (let c = 1; baslikHucresi(bas.getCell(c)); c++) sutunlar.push(String(bas.getCell(c).value ?? ""));
      const satirlar: ExcelJS.Cell[][] = [];
      for (i++; i <= ws.rowCount && ws.getRow(i).getCell(1).value !== null && ws.getRow(i).getCell(1).value !== ""; i++) satirlar.push(sutunlar.map((_, c) => ws.getRow(i).getCell(c + 1)));
      out.push({ sayfa: ws.name, sutunlar, satirlar });
    }
  }
  return out;
}
const baslikHucresi = (c: ExcelJS.Cell) => (c.fill as ExcelJS.FillPattern | undefined)?.fgColor?.argb === HEADER_ARGB;

/** Kitabın bütün hücre metinleri */
export function kitapYazisi(wb: ExcelJS.Workbook): string {
  const out: string[] = [];
  for (const ws of wb.worksheets) {
    out.push(ws.name);
    ws.eachRow((r) => r.eachCell((c) => out.push(String(c.value ?? ""))));
  }
  return out.join("\n");
}
