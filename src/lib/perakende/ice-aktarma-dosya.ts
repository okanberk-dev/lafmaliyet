/**
 * Toplu içe aktarmanın (KP-21; docs/PERAKENDE-KATALOG.md §10) dosya katmanı: sınırlar, ham hücre biçimi, dosya türü, CSV'nin
 * kodlaması ve ayrıştırması. XLSX'i sunucu okur (src/server/tablo/xlsx-oku.ts: zip sınırı ve exceljs); hücreyi ham biçime bu
 * dosya çevirir. Ham hücre JSON'a sığar ve önizlemenin taslağında saklanır: uygulama aynı hücreleri yeniden yorumlar.
 *
 * Saf: DOM'a, sunucuya ve veritabanına bağlı değil; exceljs yalnız tip olarak geçer (istemci sınırları buradan alır).
 */

import type { CellValue } from "exceljs";

import type { IceSorun, IceSorunKodu } from "./ice-aktarma";

// ---------------------------------------------------------------- Sınırlar

/** Yüklenen dosyanın en büyük hali (istemci göndermeden, eylem `File.size` ile bakar; sunucu eylemi gövdesi 4,5 MB) */
export const ICE_DOSYA_EN_COK = 4 * 1024 * 1024;
/** Boş olmayan veri satırı sınırı (toplu işlemin `TOPLU_EN_COK`'undan ayrı) */
export const ICE_AKTARMA_EN_COK = 10_000;
/** Sütun sınırı */
export const ICE_SUTUN_EN_COK = 250;
/** Hücre metninin en uzun hali; aşan hücrenin ilk `ICE_HUCRE_KESIK` karakteri saklanır, satır hata alır */
export const ICE_HUCRE_EN_COK = 1_000;
export const ICE_HUCRE_KESIK = 100;
/** Zip sınırı: girdi sayısı ve açılmış toplam boyut (`zipDenetle`) */
export const ICE_ZIP_GIRDI_EN_COK = 500;
export const ICE_ZIP_ACIK_EN_COK = 40 * 1024 * 1024;
/** Taslakta saklanan girdinin JSON metni (karakter) */
export const ICE_GIRDI_EN_COK = 16 * 1024 * 1024;
/** Satır başına tutulan hata */
export const ICE_SATIR_SORUN_EN_COK = 5;
/** Önizlemenin (taslağın) ömrü; bayatlığı plan karması yakalar, süre yalnız temizlik içindir */
export const ICE_TASLAK_OMRU_SAAT = 24;
/** Son aktarımın geri alınabildiği süre */
export const ICE_GERI_ALMA_GUN = 7;
/** Raporun saklandığı süre */
export const ICE_RAPOR_GUN = 30;
/** Ekranda gösterilenler: ilk 100 hata, ilk 50 uyarı, ilk 50 değişiklik, son 10 aktarma */
export const ICE_EKRAN_HATA = 100;
export const ICE_EKRAN_UYARI = 50;
export const ICE_EKRAN_DEGISIKLIK = 50;
export const ICE_GECMIS_SATIRI = 10;

/** Dosya adının en uzun hali */
export const ICE_DOSYA_ADI_EN_COK = 200;

/**
 * Yüklenen dosyanın saklanan adı: son "/" ya da "\\" sonrası, denetim karakterleri atılır, 200 karakterde kesilir; boşsa
 * "dosya"
 */
export function iceDosyaAdi(ad: unknown): string {
  const t = (typeof ad === "string" ? ad : "")
    .split(/[\\/]/)
    .pop()!
    .replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu, "")
    .trim();
  // Kod noktasıyla kesilir (vekil çifti ikiye bölünmez; veritabanı da karakter sayar)
  return Array.from(t).slice(0, ICE_DOSYA_ADI_EN_COK).join("").trim() || "dosya";
}

// ---------------------------------------------------------------- Ham hücre

/**
 * Dosyadan okunan hücre (JSON'a sığar; taslakta saklanır): boş; metin (kırpılmamış, yorumcu kırpar); sayı (`g`: "0000000000000"
 * gibi sıfır dolgulu biçimin genişliği); doğru/yanlış; tarih (ISO gün; dosyadan açılış sayımında `tarihSaatHam` ile saatli
 * biçimde ISO gün ve duvar saati "2026-12-13T09:30:00"); hata değeri ("#N/A"); sonucu olmayan formül; çok uzun metnin ilk
 * `ICE_HUCRE_KESIK` karakteri (`u`; satır `hucre_cok_uzun` alır)
 */
export type HamHucre = null | string | { n: number; g?: number } | { b: boolean } | { d: string } | { e: string } | { fy: true } | { u: string };

/**
 * JSON'a ve veritabanına girmeyen karakterler: NUL ve eşi olmayan vekil karakter. Aynı kurallara takılan başka bir denetim
 * karakterine (U+0001) çevrilir: ad, kod ve nitelik bu hücreyi yine "yazdırılamayan karakter" diye reddeder
 */
const JSON_DISI = /\u0000|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/** Metnin JSON'a sığan hali (bkz. JSON_DISI) */
export function jsonGuvenli(s: string): string {
  return s.replace(JSON_DISI, "\u0001");
}

/** Metin hücresi: boş ya da yalnız boşluk null; çok uzun metin kesilir (`u`) */
export function metinHucresi(s: string): HamHucre {
  if (!s.trim()) return null;
  if (s.length > ICE_HUCRE_EN_COK) return { u: jsonGuvenli(s.slice(0, ICE_HUCRE_KESIK)) };
  return jsonGuvenli(s);
}

/**
 * exceljs hücre değerinin ham hali. `numFmt` sıfır dolgulu ise ("0000000000000") sayının genişliği de saklanır: tablo programının
 * kodu sayı olarak tuttuğu ama baştaki sıfırları biçimle gösterdiği barkod geri gelir. Formülün saklı sonucu okunur; sonucu
 * yoksa `fy`. Tanınmayan nesne hata değeri sayılır
 */
export function hucreHam(value: CellValue | unknown, numFmt?: string | null): HamHucre {
  if (value == null) return null;
  if (typeof value === "string") return metinHucresi(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return { e: "?" };
    return numFmt && /^0+$/.test(numFmt) ? { n: value, g: numFmt.length } : { n: value };
  }
  if (typeof value === "boolean") return { b: value };
  if (value instanceof Date) return { d: Number.isNaN(value.getTime()) ? "?" : value.toISOString().slice(0, 10) };
  if (typeof value === "object") {
    const v = value as Record<string, unknown>;
    if (Array.isArray(v.richText)) return metinHucresi(v.richText.map((p) => (p && typeof p === "object" && typeof p.text === "string" ? p.text : "")).join(""));
    if ("hyperlink" in v && "text" in v) return hucreHam(v.text, numFmt);
    if ("formula" in v || "sharedFormula" in v) {
      const r = v.result;
      if (r === undefined) return { fy: true };
      if (r && typeof r === "object" && !(r instanceof Date) && "error" in r) return { e: jsonGuvenli(String((r as { error: unknown }).error)) };
      return hucreHam(r, numFmt);
    }
    if ("error" in v) return { e: jsonGuvenli(String(v.error)) };
  }
  return { e: "?" };
}

/** Hücre biçimi saati gösteriyor mu: tırnaklı metin ve köşeli ayraç atılınca saat (h) ya da saniye (s) kalıyor */
function saatliBicim(numFmt: string): boolean {
  return /[hs]/i.test(numFmt.replace(/\[[^\]]*]/g, "").replace(/"[^"]*"/g, ""));
}

/**
 * Tarih hücresinin saatli ham hali (dosyadan açılış sayımı, KP-48c): exceljs tarih biçimli hücreyi (seri sayı da) duvar saati
 * UTC alanlarında duran `Date` olarak verir. Biçim saati gösteriyorsa ya da biçim yokken saat sıfır değilse
 * `{ d: "2026-12-13T09:30:00" }` (saniyeye yuvarlanır), yoksa yalnız gün `{ d: "2026-12-13" }`. Formülün saklı sonucu da
 * okunur. Tarih değilse null (çağıran `hucreHam`'a düşer)
 */
export function tarihSaatHam(value: CellValue | unknown, numFmt?: string | null): HamHucre | null {
  let v = value;
  if (v && typeof v === "object" && !(v instanceof Date) && ("formula" in v || "sharedFormula" in v)) v = (v as { result?: unknown }).result;
  if (!(v instanceof Date)) return null;
  if (Number.isNaN(v.getTime())) return { d: "?" };
  const t = new Date(Math.round(v.getTime() / 1000) * 1000).toISOString();
  const saatli = numFmt ? saatliBicim(numFmt) : !t.endsWith("T00:00:00.000Z");
  return { d: saatli ? t.slice(0, 19) : t.slice(0, 10) };
}

/** Değer exceljs'te formül mü (sayfa notu `formul_sonucu` için sayılır) */
export function formulMu(value: unknown): boolean {
  return !!value && typeof value === "object" && ("formula" in value || "sharedFormula" in value);
}

/**
 * Hücrenin görünen metni: hata dosyası ve sorunun `deger`'i için. Sıfır dolgulu sayı dolgusuyla; doğru/yanlış "TRUE" ve
 * "FALSE"; sonucu olmayan formül boş
 */
export function hucreMetni(h: HamHucre): string {
  if (h == null) return "";
  if (typeof h === "string") return h;
  if ("n" in h) return h.g ? String(h.n).padStart(h.g, "0") : String(h.n);
  if ("b" in h) return h.b ? "TRUE" : "FALSE";
  if ("d" in h) return h.d;
  if ("e" in h) return h.e;
  if ("u" in h) return h.u;
  return "";
}

// ---------------------------------------------------------------- Dosya türü ve kodlama

function dosyaSorunu(kod: IceSorunKodu, seviye: IceSorun["seviye"], param?: IceSorun["param"]): IceSorun {
  return param ? { satir: null, sutun: null, kod, seviye, param } : { satir: null, sutun: null, kod, seviye };
}

/**
 * Dosyanın türü içerikten (zip imzası XLSX; eski .xls'in OLE imzası ret), yoksa uzantıdan (.csv, .txt, .tsv). ODS ve Numbers
 * da zip'tir: exceljs açamayınca `dosya_acilmadi` alır
 */
export function dosyaTuru(bayt: Uint8Array, ad: string): { tur: "xlsx" | "csv" } | { hata: IceSorun } {
  if (bayt.length === 0) return { hata: dosyaSorunu("dosya_bos", "hata") };
  if (bayt[0] === 0x50 && bayt[1] === 0x4b && bayt[2] === 0x03 && bayt[3] === 0x04) return { tur: "xlsx" };
  if (bayt[0] === 0xd0 && bayt[1] === 0xcf && bayt[2] === 0x11 && bayt[3] === 0xe0) return { hata: dosyaSorunu("tur_desteklenmiyor", "hata", { tur: "xls" }) };
  if (/\.(csv|txt|tsv)$/i.test(ad.trim())) return { tur: "csv" };
  return { hata: dosyaSorunu("tur_desteklenmiyor", "hata", { tur: "bilinmeyen" }) };
}

/**
 * CSV baytlarının metni: BOM'a göre UTF-8, UTF-16LE ya da UTF-16BE; BOM yoksa katı UTF-8, o da düşerse Windows-1252 (tablo programının
 * Windows'ta kaydettiği "CSV") ve not. Baştaki U+FEFF atılır
 */
export function metinCoz(bayt: Uint8Array): { metin: string; notlar: IceSorun[] } {
  const notlar: IceSorun[] = [];
  let metin: string;
  if (bayt[0] === 0xef && bayt[1] === 0xbb && bayt[2] === 0xbf) metin = new TextDecoder("utf-8").decode(bayt.subarray(3));
  else if (bayt[0] === 0xff && bayt[1] === 0xfe) metin = new TextDecoder("utf-16le").decode(bayt.subarray(2));
  else if (bayt[0] === 0xfe && bayt[1] === 0xff) metin = new TextDecoder("utf-16be").decode(bayt.subarray(2));
  else {
    try {
      metin = new TextDecoder("utf-8", { fatal: true }).decode(bayt);
    } catch {
      metin = new TextDecoder("windows-1252").decode(bayt);
      notlar.push(dosyaSorunu("kodlama_1252", "not"));
    }
  }
  return { metin: metin.replace(/^﻿/, ""), notlar };
}

// ---------------------------------------------------------------- CSV

/** Okunan tablo: başlıklar (1. satır), veri satırları [satır no, hücreler] ve dosya notları */
export interface OkunanTablo {
  basliklar: string[];
  satirlar: [number, HamHucre[]][];
  notlar: IceSorun[];
  /** Yalnız istenirse ve varsa (XLSX): birleştirilmiş hücrenin yinelenen yerleri, satır no → sütun (0'dan) → asıl hücrenin satırı */
  birlesik?: ReadonlyMap<number, ReadonlyMap<number, number>>;
}

/** Okuma sonucu: tablo ya da dosya hatası */
export type OkumaSonucu = OkunanTablo | { hata: IceSorun };

const TIRNAK = 0x22;
const CR = 0x0d;
const LF = 0x0a;

/**
 * RFC 4180 kayıtları: tırnaklı alan, `""` kaçışı, tırnak içinde satır sonu; satır sonu CRLF, LF ya da CR. Tırnak yalnız alanın
 * başında özeldir (ortadaki tırnak olduğu gibi kalır: `12" pillow`); kapanış tırnağından sonra ayıraca dek gelen metin alana
 * eklenir. `sinir` kayıttan sonra durur. Kapanmamış tırnakta açıldığı kaydın sırası (1'den) döner
 */
function csvKayitlari(metin: string, ayirac: string, sinir = Infinity): { kayitlar: string[][]; acik: number | null } {
  const kayitlar: string[][] = [];
  const a = ayirac.charCodeAt(0);
  const n = metin.length;
  let i = 0;
  while (i < n && kayitlar.length < sinir) {
    const kayit: string[] = [];
    for (;;) {
      let deger = "";
      if (metin.charCodeAt(i) === TIRNAK) {
        i++;
        let bas = i;
        for (;;) {
          const q = metin.indexOf('"', i);
          if (q === -1) return { kayitlar, acik: kayitlar.length + 1 };
          if (metin.charCodeAt(q + 1) === TIRNAK) {
            deger += metin.slice(bas, q + 1);
            i = q + 2;
            bas = i;
            continue;
          }
          deger += metin.slice(bas, q);
          i = q + 1;
          break;
        }
      }
      let j = i;
      while (j < n) {
        const c = metin.charCodeAt(j);
        if (c === a || c === LF || c === CR) break;
        j++;
      }
      deger += metin.slice(i, j);
      kayit.push(deger);
      i = j;
      if (i < n && metin.charCodeAt(i) === a) {
        i++;
        continue;
      }
      if (metin.charCodeAt(i) === CR) i++;
      if (metin.charCodeAt(i) === LF) i++;
      break;
    }
    kayitlar.push(kayit);
  }
  return { kayitlar, acik: null };
}

/** Sütun harfi: 0 → A, 25 → Z, 26 → AA */
export function sutunHarfi(i: number): string {
  let s = "";
  for (let k = i + 1; k > 0; k = Math.floor((k - 1) / 26)) s = String.fromCharCode(65 + ((k - 1) % 26)) + s;
  return s;
}

/**
 * CSV metninin tablosu. Ayıraç ilk satırdaki `sep=X`'ten (satır atılır, numaraya sayılmaz), yoksa virgül, noktalı virgül ve
 * sekme arasından başlık satırını en çok tanıyan (`puan`: tanınan sütun sayısı; eşitlikte en çok hücre veren). Satır no kayıt
 * sırasıdır (başlık 1); tamamen boş kayıt atlanır, numarası sayılır. Başlıktan fazla hücre atılır, eksik hücre boştur.
 * `satirEnCok`: boş olmayan veri satırı sınırı (içe aktarmada 10.000; dosyadan açılış sayımı 20.000 verir)
 */
export function csvCoz(metin: string, puan: (basliklar: string[]) => number, satirEnCok = ICE_AKTARMA_EN_COK): OkumaSonucu {
  if (!metin.trim()) return { hata: dosyaSorunu("dosya_bos", "hata") };
  let ayirac: string | null = null;
  const ilkSon = metin.search(/[\r\n]/);
  const ilk = ilkSon === -1 ? metin : metin.slice(0, ilkSon);
  const sep = /^sep=(.)$/i.exec(ilk);
  if (sep) {
    ayirac = sep[1];
    metin = ilkSon === -1 ? "" : metin.slice(ilkSon + (metin.startsWith("\r\n", ilkSon) ? 2 : 1));
  }
  if (ayirac === null) {
    let enIyi: { ayirac: string; puan: number; hucre: number } | null = null;
    for (const aday of [",", ";", "\t"]) {
      const { kayitlar } = csvKayitlari(metin, aday, 1);
      const bas = (kayitlar[0] ?? []).map((h) => h.trim());
      const p = puan(bas);
      if (!enIyi || p > enIyi.puan || (p === enIyi.puan && bas.length > enIyi.hucre)) enIyi = { ayirac: aday, puan: p, hucre: bas.length };
    }
    ayirac = enIyi!.ayirac;
  }
  const { kayitlar, acik } = csvKayitlari(metin, ayirac);
  if (acik !== null) return { hata: dosyaSorunu("tirnak_kapanmadi", "hata", { satir: acik }) };
  const basliklar = (kayitlar[0] ?? []).map((h) => jsonGuvenli(h.replace(/^﻿/, "").trim()));
  if (basliklar.length > ICE_SUTUN_EN_COK) return { hata: dosyaSorunu("cok_sutun", "hata") };
  if (puan(basliklar) === 0) return { hata: dosyaSorunu("baslik_yok", "hata") };
  const satirlar: [number, HamHucre[]][] = [];
  for (let k = 1; k < kayitlar.length; k++) {
    const kayit = kayitlar[k];
    const hucreler: HamHucre[] = basliklar.map((_, c) => (c < kayit.length ? metinHucresi(kayit[c]) : null));
    if (hucreler.every((h) => h === null)) continue;
    if (satirlar.length >= satirEnCok) return { hata: dosyaSorunu("cok_satir", "hata") };
    satirlar.push([k + 1, hucreler]);
  }
  if (!satirlar.length) return { hata: dosyaSorunu("veri_yok", "hata") };
  return { basliklar, satirlar, notlar: [] };
}
