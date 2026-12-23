/**
 * Güvenilmeyen XLSX dosyasının okunması (KP-21 içe aktarma; yalnız sunucu: node:zlib). exceljs bütün zip'i belleğe açar ve
 * açılmış boyuta, girdi sayısına sınır koymaz: önce `zipDenetle` merkezi dizini okur, her girdiyi açılmış boyut sınırıyla
 * açar (zip bombası ve çok girdili dosya burada durur), sonra exceljs okur. Sınırın işe yaraması için exceljs'in zip
 * okuyucusu (JSZip) aynı girdileri görmelidir: iki okuyucunun ayrışabileceği her zip reddedilir (`zipDenetle`). Sayfa,
 * başlık ve satırlar ham hücre biçimine çevrilir (src/lib/perakende/ice-aktarma-dosya.ts); yorum ve eşleme saf kurallardadır.
 *
 * Veri katmanına ve veritabanına dokunmaz; `server-only` yok: saf test doğrudan içe aktarır.
 */

import { inflateRawSync } from "node:zlib";

import ExcelJS from "exceljs";

import { iceSorun, type IceSorun } from "@/lib/perakende/ice-aktarma";
import {
  formulMu,
  hucreHam,
  hucreMetni,
  ICE_AKTARMA_EN_COK,
  ICE_SUTUN_EN_COK,
  ICE_ZIP_ACIK_EN_COK,
  ICE_ZIP_GIRDI_EN_COK,
  tarihSaatHam,
  type HamHucre,
  type OkunanTablo,
} from "@/lib/perakende/ice-aktarma-dosya";

/** Merkezi dizin sonu (EOCD), merkezi dizin girdisi ve yerel başlık imzaları */
const EOCD = 0x06054b50;
const MERKEZ = 0x02014b50;
const YEREL = 0x04034b50;
/** EOCD'nin en uzak olabileceği yer: 22 baytlık kayıt + en çok 65.535 baytlık yorum */
const EOCD_ARAMA = 22 + 0xffff;

/**
 * Zip sınırı (exceljs'ten önce): EOCD bulunmazsa, EOCD tek diskli ve ZIP64'süz bir zip'i anlatmıyorsa, merkezi dizin EOCD'de
 * bitmiyorsa, şifreli girdi, desteklenmeyen sıkıştırma ya da dosyanın dışına taşan girdi `dosya_acilmadi`; girdi sayısı ya
 * da açılmış toplam boyut sınırı aşarsa `acilmis_cok_buyuk`. Sıkıştırılmış girdi kalan sınırla açılır (`maxOutputLength`):
 * bomba bellekte büyümeden durur. Sorun yoksa null.
 *
 * EOCD'nin bütün alanları denetlenir, çünkü JSZip (exceljs 4.4) üç yerde bu sayımdan ayrılır: disk, sayı, boyut ya da ofset
 * alanı en büyük değerdeyse (0xFFFF, 0xFFFFFFFF) ZIP64 kaydının gösterdiği başka bir dizine geçer; ofset + boyut EOCD'ye
 * varmıyorsa aradaki farkı öne eklenmiş veri sayıp bütün ofsetleri kaydırır; merkezi kayıtları EOCD'deki sayıya bakmadan
 * imza sürdükçe okur. Bu yüzden yalnız disk alanları 0, iki sayı eşit, ofset + boyut tam EOCD ve sayılan kayıtlar tam
 * EOCD'de biten zip geçer: iki okuyucu aynı girdileri görür, sınır exceljs'in açtığı her girdiyi kapsar
 */
export function zipDenetle(bayt: Uint8Array, sinir: { girdi: number; acik: number } = { girdi: ICE_ZIP_GIRDI_EN_COK, acik: ICE_ZIP_ACIK_EN_COK }): IceSorun | null {
  const acilmadi = iceSorun("dosya_acilmadi");
  const buyuk = iceSorun("acilmis_cok_buyuk");
  const v = new DataView(bayt.buffer, bayt.byteOffset, bayt.byteLength);
  const u32 = (o: number) => (o >= 0 && o + 4 <= bayt.length ? v.getUint32(o, true) : -1);
  const u16 = (o: number) => (o >= 0 && o + 2 <= bayt.length ? v.getUint16(o, true) : -1);

  let eocd = -1;
  for (let o = bayt.length - 22; o >= Math.max(0, bayt.length - EOCD_ARAMA); o--) {
    if (u32(o) === EOCD) {
      eocd = o;
      break;
    }
  }
  if (eocd < 0) return acilmadi;
  const disk = u16(eocd + 4);
  const dizinDiski = u16(eocd + 6);
  const diskteGirdi = u16(eocd + 8);
  const girdiSayisi = u16(eocd + 10);
  const dizinBoyutu = u32(eocd + 12);
  const dizinOfseti = u32(eocd + 16);
  // Tek disk, ZIP64 yok (en büyük değerli alan yok), dizin tam EOCD'de biter (öne eklenmiş veri yok)
  if (disk !== 0 || dizinDiski !== 0 || diskteGirdi !== girdiSayisi) return acilmadi;
  if (girdiSayisi === 0xffff || dizinBoyutu === 0xffffffff || dizinOfseti === 0xffffffff) return acilmadi;
  if (dizinOfseti + dizinBoyutu !== eocd) return acilmadi;
  if (girdiSayisi > sinir.girdi) return buyuk;

  let kalan = sinir.acik;
  let o = dizinOfseti;
  for (let k = 0; k < girdiSayisi; k++) {
    if (o + 46 > eocd || u32(o) !== MERKEZ) return acilmadi;
    const bayrak = u16(o + 8);
    const yontem = u16(o + 10);
    const sikisik = u32(o + 20);
    const adUzunlugu = u16(o + 28);
    const ekUzunlugu = u16(o + 30);
    const yorumUzunlugu = u16(o + 32);
    const yerel = u32(o + 42);
    if ([bayrak, yontem, sikisik, adUzunlugu, ekUzunlugu, yorumUzunlugu, yerel].some((x) => x < 0)) return acilmadi;
    if (bayrak & 1) return acilmadi;
    if (yontem !== 0 && yontem !== 8) return acilmadi;
    if (u32(yerel) !== YEREL) return acilmadi;
    const yerelAd = u16(yerel + 26);
    const yerelEk = u16(yerel + 28);
    if (yerelAd < 0 || yerelEk < 0) return acilmadi;
    const bas = yerel + 30 + yerelAd + yerelEk;
    const son = bas + sikisik;
    if (son > bayt.length) return acilmadi;
    let boyut: number;
    if (yontem === 8) {
      if (kalan <= 0) return buyuk;
      try {
        boyut = inflateRawSync(bayt.subarray(bas, son), { maxOutputLength: kalan }).length;
      } catch (e) {
        return e instanceof RangeError ? buyuk : acilmadi;
      }
    } else boyut = sikisik;
    kalan -= boyut;
    if (kalan < 0) return buyuk;
    o += 46 + adUzunlugu + ekUzunlugu + yorumUzunlugu;
  }
  // Sayılan kayıtlar tam EOCD'de biter: arada sayılmamış (JSZip'in yine okuyacağı) merkezi kayıt kalmaz
  if (o !== eocd) return acilmadi;
  return null;
}

/** Ürün sayfasının adı (sadeleşmiş): "Products" ya da "Ürünler" */
const URUN_SAYFASI = new Set(["products", "urunler"]);
/** Okunmayan ama not da düşürmeyen açıklama sayfası */
const ACIKLAMA_SAYFASI = new Set(["instructions", "aciklama"]);

function sayfaAnahtari(ad: string): string {
  return ad
    .replace(/[İI]/g, "i")
    .toLowerCase()
    .replace(/ı/g, "i")
    .replace(/ü/g, "u")
    .replace(/ç/g, "c")
    .replace(/ş/g, "s")
    .replace(/ğ/g, "g")
    .replace(/ö/g, "o")
    .replace(/[^a-z0-9]/g, "");
}

/** XLSX'in tablosu ve okunan sayfanın adı ya da dosya hatası */
export type XlsxOkuma = (OkunanTablo & { sayfa: string }) | { hata: IceSorun };

/**
 * Okumanın seçenekleri (dosyadan açılış sayımı, KP-48c): boş olmayan veri satırı sınırı (varsayılan içe aktarmanınki), aranan
 * sayfa adları (sadeleşmiş; varsayılan "Products" ve "Ürünler"), tarih hücresi saatiyle (`tarihSaatHam`), birleştirilmiş
 * hücrelerin yinelenen yerleri (`birlesik`: exceljs asıl hücrenin değerini birleşimin her hücresinde verir)
 */
export interface XlsxSecenekleri {
  satirEnCok?: number;
  sayfaAdlari?: ReadonlySet<string>;
  tarihSaat?: boolean;
  birlesik?: boolean;
}

/**
 * XLSX'in tablosu: zip sınırı, exceljs, sayfa seçimi ("Products" ya da "Ürünler", yoksa görünen ilk sayfa), başlıklar (1. satır)
 * ve boş olmayan veri satırları (dosyadaki satır numarasıyla). Notlar: başka dolu sayfa varsa okunan sayfa, gizli satır,
 * saklı sonucu kullanılan formül
 */
export async function xlsxOku(bayt: Uint8Array, secenek: XlsxSecenekleri = {}): Promise<XlsxOkuma> {
  const satirEnCok = secenek.satirEnCok ?? ICE_AKTARMA_EN_COK;
  const sayfaAdlari = secenek.sayfaAdlari ?? URUN_SAYFASI;
  const ham = (v: unknown, numFmt: string | undefined): HamHucre => (secenek.tarihSaat ? (tarihSaatHam(v, numFmt) ?? hucreHam(v, numFmt)) : hucreHam(v, numFmt));
  const zip = zipDenetle(bayt);
  if (zip) return { hata: zip };
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(Buffer.from(bayt) as unknown as ArrayBuffer);
  } catch {
    return { hata: iceSorun("dosya_acilmadi") };
  }
  const sayfalar = wb.worksheets;
  const ws = sayfalar.find((s) => sayfaAdlari.has(sayfaAnahtari(s.name))) ?? sayfalar.find((s) => s.state === "visible");
  if (!ws) return { hata: iceSorun("sayfa_yok") };
  if (ws.columnCount > ICE_SUTUN_EN_COK) return { hata: iceSorun("cok_sutun") };

  const notlar: IceSorun[] = [];
  const baska = sayfalar.some((s) => s !== ws && s.state === "visible" && s.actualRowCount > 0 && !ACIKLAMA_SAYFASI.has(sayfaAnahtari(s.name)));
  if (baska) notlar.push(iceSorun("okunan_sayfa", { param: { ad: ws.name } }));

  const genislik = ws.columnCount;
  const basliklar: string[] = Array.from({ length: genislik }, () => "");
  ws.getRow(1).eachCell({ includeEmpty: false }, (c, i) => {
    if (i <= genislik) basliklar[i - 1] = hucreMetni(hucreHam(c.value, c.numFmt)).trim();
  });
  const satirlar: [number, HamHucre[]][] = [];
  const birlesik = new Map<number, Map<number, number>>();
  let gizli = 0;
  let formul = 0;
  let cok = false;
  ws.eachRow({ includeEmpty: false }, (row, no) => {
    if (no === 1 || cok) return;
    const hucreler: HamHucre[] = Array.from({ length: genislik }, () => null);
    let dolu = false;
    let satirFormulu = 0;
    row.eachCell({ includeEmpty: false }, (c, i) => {
      if (i > genislik) return;
      const h = ham(c.value, c.numFmt);
      if (formulMu(c.value) && !(h && typeof h === "object" && "fy" in h)) satirFormulu++;
      hucreler[i - 1] = h;
      if (h !== null) dolu = true;
      if (secenek.birlesik && h !== null && c.isMerged && c.master !== c) birlesik.set(no, (birlesik.get(no) ?? new Map<number, number>()).set(i - 1, Number(c.master.row)));
    });
    if (!dolu) return;
    if (satirlar.length >= satirEnCok) {
      cok = true;
      return;
    }
    if (row.hidden) gizli++;
    formul += satirFormulu;
    satirlar.push([no, hucreler]);
  });
  if (cok) return { hata: iceSorun("cok_satir") };
  if (!basliklar.some(Boolean) && !satirlar.length) return { hata: iceSorun("dosya_bos") };
  if (!satirlar.length) return { hata: iceSorun("veri_yok") };
  if (gizli) notlar.push(iceSorun("gizli_satir", { param: { sayi: gizli } }));
  if (formul) notlar.push(iceSorun("formul_sonucu", { param: { sayi: formul } }));
  return { sayfa: ws.name, basliklar, satirlar, notlar, ...(birlesik.size ? { birlesik } : {}) };
}
