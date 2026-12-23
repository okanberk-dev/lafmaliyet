/**
 * Mağazanın Stok özeti listesinin indirilen dosyası (.xlsx; docs/MAGAZA-STOK.md › Stok özeti ekranı › Listeyi indir).
 * Satırlar ekranın satırlarıdır: veri katmanı (src/server/perakende/stok-ozeti.ts stokOzetiDosyasi) ekranla aynı hesap ve
 * süzgeçten geçirir, yalnız sayfaya bölmez. Bu dosya yalnız yazar: süzmez, sıralamaz, değer hesaplamaz.
 *
 * - İlk satır neyin listesi olduğunu söyler (şube, seçiliyse yer, süzgeç, arama, ürün sayısı); deneme özetinde "deneme" uyarısıyla başlar.
 *   İkinci satır başlıklar (şubenin dilinde, src/lib/perakende/stok-ozeti-metin.ts), sonra ürünler.
 * - Sütunlar: ürün, nitelikler, barkod, stok kodu, miktar, birim, durum, az kalan eşiği (ürüne geçen; 0: hiç az kalan
 *   sayılmaz), özetin anı. Değer ve alış maliyeti sütunları YALNIZ
 *   maliyetler verilince (veri katmanı yalnız yöneticide verir: `maliyetGorur`); verilmezse başlık da hücre de yoktur.
 * - Tutar şubenin para biriminde, ana birimde sayı hücresi (şubenin kesriyle); para dönüşümü yok. Barkod ve stok kodu Metin
 *   biçiminde. Özetin anı şubenin saat diliminde "YYYY-AA-GG SS:DD". Hiçbir hücre formül değildir.
 * - Satır sınırı `STOK_DOSYA_EN_COK`: aşan liste kesilmez, yazılmaz (veri katmanı önce reddeder; burada da atılır).
 *
 * Saf: veritabanına ve Next'e bağlı değil; yalnız sunucu çağırır (istemci bileşeni exceljs'i taşımaz).
 */

import type ExcelJS from "exceljs";

import { fileSlug } from "../documents";
import type { SubeDili } from "../sube-tipi";

import { BASLIK_ZEMINI, genislikleriAyarla, metin, yeniKitap } from "./ice-aktarma-kitap";
import { ALT_BIRIM, niteliklerOzeti } from "./katalog";
import { STOK_DOSYA_EN_COK, type StokOzetiSatiri, type StokSuzgeci } from "./stok-ozeti";
import { stokOzetiMetinleri } from "./stok-ozeti-metin";
import { birimAdi } from "./urun-metin";

export interface StokOzetiKitabiSecenekleri {
  dil: SubeDili | string;
  subeAdi: string;
  /** Şubenin para birimi (başlıkta) ve kesri (KES 0: tam tutar) */
  currency: string;
  kesir: number;
  saatDilimi: string;
  /** Listenin özeti: anı (ISO) ve deneme kipinin özeti mi */
  ozet: { an: string; deneme: boolean };
  suzgec: StokSuzgeci;
  arama: string;
  /** İç depolar: listenin yeri ("Mağaza" ya da deponun adı); bütün yerlerin toplamında boş */
  yer?: string | null;
  /**
   * Ürünün alış maliyeti (alt birimde; boşsa null). YALNIZ maliyet gören kişide verilir: verilince değer ve alış maliyeti
   * sütunları eklenir; verilmezse (müdür) bu sütunların başlığı da hücresi de yoktur
   */
  maliyetler?: ReadonlyMap<number, number | null> | null;
}

/** Liste dosyaya sığar mı (en çok `STOK_DOSYA_EN_COK` satır) */
export function stokDosyasinaSigar(satirSayisi: number): boolean {
  return satirSayisi <= STOK_DOSYA_EN_COK;
}

/** Dosyanın adı: `<şube>-stok-ozeti-YYYY-AA-GG.xlsx` (EN `-stock-summary-`), deneme özetinde `-deneme-` (EN `-training-`) */
export function stokOzetiDosyaAdi(subeAdi: string, dil: SubeDili | string, saatDilimi: string, deneme: boolean, simdi: Date = new Date()): string {
  const m = stokOzetiMetinleri(dil);
  const gun = new Intl.DateTimeFormat("en-CA", { timeZone: saatDilimi, year: "numeric", month: "2-digit", day: "2-digit" }).format(simdi);
  const sube = fileSlug(subeAdi) || (dil === "en" ? "store" : "magaza");
  return `${sube}-${m.dosya.adEki}${deneme ? `-${m.dosya.denemeEki}` : ""}-${gun}.xlsx`;
}

/** Özetin anı şubenin saat diliminde: "2026-12-13 22:05" (dilden bağımsız, sıralanır) */
export function ozetAniYazisi(iso: string, saatDilimi: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: saatDilimi, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

type Sutun = "urun" | "nitelik" | "barkod" | "sku" | "miktar" | "birim" | "durum" | "esik" | "an" | "deger" | "maliyet";

/** Sütunların sırası; değer ve alış maliyeti yalnız maliyet görende */
export function stokDosyasiSutunlari(maliyet: boolean): Sutun[] {
  return ["urun", "nitelik", "barkod", "sku", "miktar", "birim", "durum", "esik", "an", ...(maliyet ? (["deger", "maliyet"] as const) : [])];
}

/** Listenin çalışma kitabı: tek sayfa, ilk satır neyin listesi, ikinci satır başlıklar (dondurulmuş, süzgeçli) */
export function stokOzetiKitabi(satirlar: readonly StokOzetiSatiri[], o: StokOzetiKitabiSecenekleri): ExcelJS.Workbook {
  // Veri katmanı önce reddeder; sınırı aşan liste burada da sessizce kesilmez
  // dil-sabit: iç denetim; ekrana çıkmaz
  if (!stokDosyasinaSigar(satirlar.length)) throw new RangeError(`Stok özeti listesi en çok ${STOK_DOSYA_EN_COK} satır: ${satirlar.length}`);
  const m = stokOzetiMetinleri(o.dil);
  const dil: SubeDili = o.dil === "en" ? "en" : "tr";
  const maliyetler = o.maliyetler ?? null;
  const sutunlar = stokDosyasiSutunlari(maliyetler !== null);
  const s = m.dosya.sutun;
  const basliklar = sutunlar.map((x) => (x === "deger" ? s.deger(o.currency) : x === "maliyet" ? s.maliyet(o.currency) : s[x]));
  const tutarBicimi = o.kesir === 0 ? "#,##0" : "#,##0.00";
  const an = ozetAniYazisi(o.ozet.an, o.saatDilimi);

  const wb = yeniKitap();
  const ws = wb.addWorksheet(m.baslik, { views: [{ state: "frozen", ySplit: 2 }] });
  sutunlar.forEach((x, i) => {
    if (x === "barkod" || x === "sku") ws.getColumn(i + 1).numFmt = "@";
  });

  const ust = m.dosya.baslik(satirlar.length, o.subeAdi, m.suzgec[o.suzgec], o.arama, o.yer);
  const ilk = ws.getCell(1, 1);
  ilk.value = metin(o.ozet.deneme ? `${m.dosya.deneme} · ${ust}` : ust);
  ilk.font = { bold: true };

  const baslik = ws.getRow(2);
  basliklar.forEach((b, i) => {
    const c = baslik.getCell(i + 1);
    c.value = metin(b);
    c.font = { bold: true };
    c.fill = BASLIK_ZEMINI;
    c.alignment = { vertical: "middle" };
  });

  satirlar.forEach((x, n) => {
    const r = ws.getRow(n + 3);
    sutunlar.forEach((sutun, i) => {
      const c = r.getCell(i + 1);
      switch (sutun) {
        case "urun":
          c.value = metin(x.ad ?? m.bilinmeyen(x.id));
          break;
        case "nitelik": {
          const v = niteliklerOzeti(x.nitelikler);
          if (v) c.value = metin(v);
          break;
        }
        case "barkod":
        case "sku": {
          const v = sutun === "barkod" ? x.barkod : x.sku;
          if (v) {
            c.value = metin(v);
            c.numFmt = "@";
          }
          break;
        }
        case "miktar":
          c.value = x.miktar;
          break;
        case "birim":
          c.value = metin(birimAdi(x.satisBirimi, dil, true));
          break;
        case "durum":
          c.value = m.durum[x.durum];
          break;
        case "esik":
          c.value = x.azEsigi;
          break;
        case "an":
          c.value = an;
          break;
        case "deger":
          if (x.deger?.tur === "tutar") {
            c.value = x.deger.tutar / ALT_BIRIM;
            c.numFmt = tutarBicimi;
          } else if (x.deger) c.value = x.deger.tur === "maliyetsiz" ? m.satirMaliyetsiz : m.satirEksi;
          break;
        case "maliyet": {
          const v = maliyetler?.get(x.id);
          if (v != null) {
            c.value = v / ALT_BIRIM;
            c.numFmt = tutarBicimi;
          }
          break;
        }
      }
    });
  });

  ws.autoFilter = { from: { row: 2, column: 1 }, to: { row: satirlar.length + 2, column: sutunlar.length } };
  genislikleriAyarla(ws, sutunlar.length);
  // İlk satırın uzun metni ilk sütunu genişletmesin (genişlik başlık ve ürün adına göre)
  let gerek = 8;
  ws.getColumn(1).eachCell({ includeEmpty: false }, (c, satir) => {
    if (satir > 1 && typeof c.value === "string") gerek = Math.max(gerek, Math.min(c.value.length, 40));
  });
  ws.getColumn(1).width = Math.min(gerek + 2, 50);
  return wb;
}
