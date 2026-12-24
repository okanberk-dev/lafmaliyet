/**
 * Dosyadan açılış sayımı (KP-48c; docs/MAGAZA-STOK.md › Dosyadan açılış sayımı): sütunların başlıkla tanınması, hücrelerin
 * okunması (kod, adet, sayım zamanı, bölüm), satır planı (geçerli, uyarılı, hatalı ve nedeni), planın kararlı özü, belirleyici
 * olay kimliği ve dosyanın "cihaz" anahtarı. Dosya biçimi KP-21'in altyapısıdır (src/lib/perakende/ice-aktarma-dosya.ts; XLSX'i
 * sunucu okur: src/server/tablo/xlsx-oku.ts); planı veri katmanı kilit altında yeniden kurar (src/server/perakende/sayim-dosya.ts).
 *
 * Kurallar (sözleşme › Saat ve sıra): olayın anı dosyadaki sayım zamanıdır; ofsetsiz an şubenin saat diliminde okunur, gün
 * önce yazılır (GG/AA/YYYY), yalnız tarih yazılmışsa hata; belgenin açılışından önceki an kabul edilir (kâğıtta sayılıp sonra
 * girilen sayım), gelecekteki an (5 dakikadan sonrası) hata, bir yıldan eski an uyarı. Adet 1…1.000.000 tam sayı; sıfır
 * yazılmaz (sayılmayan ürüne onayda karar verilir), binlik ayırıcılı yazım belirsiz sayılır. Bilinmeyen barkod yazılmaz, nedeni
 * listelenir. Kör sayım: plan beklenen, fark, stok, maliyet ve fiyat taşımaz.
 *
 * Aynı okuyucu mal kabule dosyadan eklemede de kullanılır (`DosyaBelgesi` "mal_kabul"; docs/MAGAZA-STOK.md › Mal kabule dosyadan
 * ekleme): sütunlar yalnız kod ve adet (zaman ve bölüm sütunu yok sayılır, olayın anı yükleme anı). Bilinmeyen barkod telefonun
 * okutması gibi davranır: yazılır ve ürününü bekler; barkodsuz bilinmeyen stok kodu bekleyemez, yazılmaz ve listelenir. Okutulamayan
 * metin (toplam satırı, tablo artığı) barkod sayılmaz, beklemez. Barkodu tanınmayan satır stok koduyla eşlenebilir.
 *
 * Saf: DOM'a, sunucuya ve veritabanına bağlı değil.
 */

import { gs1Tutar, GTIN_BOYLARI, upcEKarsiligi } from "../gs1";
import { bilimselGosterimMi, baslikAnahtari, SAYI_KOD_SINIRI, type IceSorun } from "./ice-aktarma";
import { hucreMetni, iceDosyaAdi, sutunHarfi, type HamHucre, type OkunanTablo } from "./ice-aktarma-dosya";
import { aramaMetni, denetimKarakteriVar, kategoriOnekiTutar, kodKarakterHatasi, metinYaz, urunKoduYaz } from "./katalog";
import { DOSYA_CIHAZ_ONEKI, dosyaCihaziMi } from "./sayim-onay";
import { adetleSayilir, AN_YIL_ARALIGI, BARKOD_EN_COK, BELGE_SATIR_EN_COK, BOLUM_EN_COK, okutmaBarkodu, SATIR_TOPLAM_EN_COK } from "./stok-belgesi";

/** Dosyanın eklendiği belge: açılış sayımı ya da mal kabul */
export type DosyaBelgesi = "sayim" | "mal_kabul";

// ---------------------------------------------------------------- Sınırlar

/** Boş olmayan veri satırı sınırı (belgenin ürün sınırı `BELGE_SATIR_EN_COK` ayrıca) */
export const SAYIM_DOSYA_SATIR_EN_COK = 20_000;
/** Sayım zamanının sunucunun şimdisini aşabileceği pay: sonrası "gelecekte" hatası */
export const SAYIM_DOSYA_GELECEK_PAYI_MS = 5 * 60_000;
/** Bu kadar eski sayım zamanı uyarı alır (yine yazılır) */
export const SAYIM_DOSYA_ESKI_MS = 365 * 24 * 3_600_000;
/** Satır başına tutulan sorun */
const SATIR_SORUN_EN_COK = 5;
/** Dosyanın "cihaz" adı (olayın `cihaz_adi`'sı; veritabanının sınırı) */
export const SAYIM_DOSYA_ADI_EN_COK = 80;
/** XLSX'te aranan sayfa adları (sadeleşmiş); yoksa görünen ilk sayfa okunur */
export const SAYIM_SAYFA_ADLARI: ReadonlySet<string> = new Set(["count", "counts", "sayim", "sayimlar"]);

// ---------------------------------------------------------------- Dosyanın cihazı ve olay kimliği

export { DOSYA_CIHAZ_ONEKI, dosyaCihaziMi };

/** Dosyanın cihaz anahtarı (aynı dosya aynı anahtar; telefonun cihaz kimliği bu biçimi alamaz) */
export function dosyaCihazi(dosyaOzeti: string): string {
  return `${DOSYA_CIHAZ_ONEKI}${dosyaOzeti.slice(0, 16)}`;
}

/** Dosyanın olaylarda ve listede görünen adı: KP-21'in dosya adı kuralı, 80 karakterde kesilir */
export function sayimDosyaAdi(ad: unknown): string {
  return Array.from(iceDosyaAdi(ad)).slice(0, SAYIM_DOSYA_ADI_EN_COK).join("").trim() || "dosya";
}

/**
 * Olay kimliğinin tohumu: belge, dosyanın sha256'sı ve satır no (sunucu sha256'sını alır, `uuidBicimi` uuid yapar). Aynı dosya
 * aynı sayıma ikinci kez yüklenirse aynı kimlikler çıkar: olaylar "yinelenen" olur, iki kez sayılmaz. `kusak`: dosya geri
 * alındıktan sonra yeniden yüklenirse geri alınmış kimliğin yerine bir sonraki kuşak (0'da tohum şartnamedeki üçlüdür)
 */
export function olayKimligiTohumu(belgeId: number, dosyaOzeti: string, satir: number, kusak = 0): string {
  return kusak ? `${belgeId}:${dosyaOzeti}:${satir}:${kusak}` : `${belgeId}:${dosyaOzeti}:${satir}`;
}

/** Geri alma olayının tohumu (asıl olayın kimliğiyle; aynı olay iki kez geri alınmaz) */
export function geriAlmaTohumu(olayId: string): string {
  return `geri:${olayId}`;
}

/** Onaltılık özetin (en az 32 hane) uuid biçimi: sürüm 5 ve RFC 4122 varyant bitleriyle (olayın `id` sütunu uuid) */
export function uuidBicimi(hex: string): string {
  const h = hex.toLowerCase();
  if (!/^[0-9a-f]{32,}$/.test(h)) throw new Error("Özet onaltılık olmalı (en az 32 hane)");
  const varyant = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${varyant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

// ---------------------------------------------------------------- Sorunlar

export type SayimDosyaSeviye = "hata" | "uyari" | "not";

/** Sorun kodları: seviye ve dosya düzeyinde mi (dosya hatası önizlemeyi durdurur). Metinleri sayim-dosya-metin.ts'te iki dilde */
export const SAYIM_DOSYA_SORUNLARI = {
  // dosya hataları (KP-21'in okuyucusundan gelenler aynı adla)
  tur_desteklenmiyor: { seviye: "hata", dosya: true },
  dosya_bos: { seviye: "hata", dosya: true },
  veri_yok: { seviye: "hata", dosya: true },
  dosya_cok_buyuk: { seviye: "hata", dosya: true },
  dosya_acilmadi: { seviye: "hata", dosya: true },
  acilmis_cok_buyuk: { seviye: "hata", dosya: true },
  sayfa_yok: { seviye: "hata", dosya: true },
  baslik_yok: { seviye: "hata", dosya: true },
  cok_satir: { seviye: "hata", dosya: true },
  cok_sutun: { seviye: "hata", dosya: true },
  tirnak_kapanmadi: { seviye: "hata", dosya: true },
  cift_sutun: { seviye: "hata", dosya: true },
  zaman_iki_sutun: { seviye: "hata", dosya: true },
  kod_sutunu_yok: { seviye: "hata", dosya: true },
  adet_sutunu_yok: { seviye: "hata", dosya: true },
  zaman_sutunu_yok: { seviye: "hata", dosya: true },
  belge_satir_cok: { seviye: "hata", dosya: true },
  // dosya notları
  yok_sayilan_sutunlar: { seviye: "not", dosya: true },
  kodlama_1252: { seviye: "not", dosya: true },
  formul_sonucu: { seviye: "not", dosya: true },
  gizli_satir: { seviye: "not", dosya: true },
  okunan_sayfa: { seviye: "not", dosya: true },
  sayi_hucresi_kod: { seviye: "not", dosya: true },
  dosya_onceden: { seviye: "not", dosya: true },
  dosya_baska_belgede: { seviye: "not", dosya: true },
  // satır hataları (satır yazılmaz)
  kod_yok: { seviye: "hata", dosya: false },
  hucre_gecersiz: { seviye: "hata", dosya: false },
  bilimsel_gosterim: { seviye: "hata", dosya: false },
  sayi_kod: { seviye: "hata", dosya: false },
  barkod_uzun: { seviye: "hata", dosya: false },
  bilinmeyen_barkod: { seviye: "hata", dosya: false },
  bilinmeyen_sku: { seviye: "hata", dosya: false },
  adetle_sayilmiyor: { seviye: "hata", dosya: false },
  adet_yok: { seviye: "hata", dosya: false },
  adet_gecersiz: { seviye: "hata", dosya: false },
  adet_kesirli: { seviye: "hata", dosya: false },
  adet_eksi: { seviye: "hata", dosya: false },
  adet_binlik: { seviye: "hata", dosya: false },
  adet_birlesik: { seviye: "hata", dosya: false },
  adet_cok: { seviye: "hata", dosya: false },
  toplam_cok: { seviye: "hata", dosya: false },
  zaman_yok: { seviye: "hata", dosya: false },
  zaman_gecersiz: { seviye: "hata", dosya: false },
  zaman_saatsiz: { seviye: "hata", dosya: false },
  zaman_gun_ay: { seviye: "hata", dosya: false },
  zaman_gelecek: { seviye: "hata", dosya: false },
  bolum_gecersiz: { seviye: "hata", dosya: false },
  // satır uyarıları
  adet_sifir: { seviye: "uyari", dosya: false },
  zaten_sayilmis: { seviye: "uyari", dosya: false },
  kapsam_disi: { seviye: "uyari", dosya: false },
  zaman_eski: { seviye: "uyari", dosya: false },
  elle_degisti: { seviye: "uyari", dosya: false },
  onceden_adetle_degil: { seviye: "uyari", dosya: false },
  // yalnız mal kabulde
  barkod_degil: { seviye: "hata", dosya: false },
  sku_ile_eslesti: { seviye: "uyari", dosya: false },
  sku_baska_urun: { seviye: "uyari", dosya: false },
  bekleyen_barkod: { seviye: "uyari", dosya: false },
  bekliyor_onceden: { seviye: "uyari", dosya: false },
  arsivdeki_urun: { seviye: "uyari", dosya: false },
} as const satisfies Record<string, { seviye: SayimDosyaSeviye; dosya: boolean }>;

export type SayimDosyaSorunKodu = keyof typeof SAYIM_DOSYA_SORUNLARI;

/** Sorun: kod, seviyesi, değişkenleri ve hücrenin metni (en çok 60 karakter) */
export interface SayimDosyaSorunu {
  kod: SayimDosyaSorunKodu;
  seviye: SayimDosyaSeviye;
  param?: Record<string, string | number>;
  deger?: string;
}

const DEGER_EN_COK = 60;

export function sayimSorunu(kod: SayimDosyaSorunKodu, o: { param?: Record<string, string | number>; deger?: string } = {}): SayimDosyaSorunu {
  const s: SayimDosyaSorunu = { kod, seviye: SAYIM_DOSYA_SORUNLARI[kod].seviye };
  if (o.param) s.param = o.param;
  if (o.deger !== undefined) s.deger = o.deger.slice(0, DEGER_EN_COK);
  return s;
}

/**
 * KP-21'in dosya okuyucusunun sorunu (dosya türü, kodlama, zip, CSV, sayfa) bu işin koduna: aynı adlı dosya sorunu olduğu gibi,
 * satır sınırı bu işin sınırıyla; tanınmayan "dosya okunamadı"
 */
export function iceSorunundan(s: IceSorun): SayimDosyaSorunu {
  if (s.kod === "cok_satir") return sayimSorunu("cok_satir", { param: { en: SAYIM_DOSYA_SATIR_EN_COK } });
  if (s.kod === "baslik_yok") return sayimSorunu("baslik_yok");
  const k = s.kod as string;
  if (Object.hasOwn(SAYIM_DOSYA_SORUNLARI, k) && SAYIM_DOSYA_SORUNLARI[k as SayimDosyaSorunKodu].dosya) {
    return sayimSorunu(k as SayimDosyaSorunKodu, s.param ? { param: s.param } : {});
  }
  return sayimSorunu("dosya_acilmadi");
}

// ---------------------------------------------------------------- Sütunlar

export const SAYIM_SUTUNLARI = ["barkod", "sku", "adet", "zaman", "bolum"] as const;
export type SayimSutunu = (typeof SAYIM_SUTUNLARI)[number];

/** Mal kabul dosyasının sütunları: zaman ve bölüm sütunu yok sayılır (önizlemenin notunda adıyla) */
export const MAL_KABUL_SUTUNLARI = ["barkod", "sku", "adet"] as const satisfies readonly SayimSutunu[];

/** Belgenin dosyasında okunan sütunlar */
function belgeSutunlari(belge: DosyaBelgesi): readonly SayimSutunu[] {
  return belge === "mal_kabul" ? MAL_KABUL_SUTUNLARI : SAYIM_SUTUNLARI;
}

/** Sütunun şablon başlığı (EN/TR) ve okurken tanınan eş adları (büyük/küçük harf, boşluk ve noktalama duyarsız) */
export const SAYIM_SUTUN_ADLARI: Readonly<Record<SayimSutunu, { en: string; tr: string; esAdlar: readonly string[] }>> = {
  barkod: { en: "Barcode", tr: "Barkod", esAdlar: ["EAN", "GTIN"] },
  sku: { en: "SKU", tr: "Stok kodu", esAdlar: ["Stock code"] },
  adet: { en: "Quantity", tr: "Adet", esAdlar: ["Qty", "Count", "Miktar"] },
  zaman: { en: "Counted at", tr: "Sayım zamanı", esAdlar: ["Count time", "Date", "Time", "Tarih"] },
  bolum: { en: "Section", tr: "Bölüm", esAdlar: ["Location", "Raf"] },
};

const BASLIK_SUTUNU: ReadonlyMap<string, SayimSutunu> = (() => {
  const m = new Map<string, SayimSutunu>();
  for (const k of SAYIM_SUTUNLARI) {
    const a = SAYIM_SUTUN_ADLARI[k];
    for (const ad of [a.en, a.tr, ...a.esAdlar]) m.set(baslikAnahtari(ad).anahtar, k);
  }
  return m;
})();

/** Başlığın sütunu ("Counted at (Nairobi)" → zaman; tanınmazsa null) */
export function sayimBaslikSutunu(baslik: string | null | undefined): SayimSutunu | null {
  const b = (baslik ?? "").trim();
  if (!b) return null;
  return BASLIK_SUTUNU.get(baslikAnahtari(b).anahtar) ?? null;
}

export interface SayimBaslikTanima {
  /** Başlıkla aynı sırada; tanınmayan ya da boş sütun null */
  sutunlar: (SayimSutunu | null)[];
  /** Tanınmayan sütunların başlıkları (önizlemede "yok sayılan sütunlar") */
  yokSayilan: string[];
  /** Dosya hataları (önizleme durur) */
  hatalar: SayimDosyaSorunu[];
}

/**
 * Başlık satırını tanır. Aynı alana iki sütun dosya hatasıdır (tarih ve saat ayrı sütunda: `zaman_iki_sutun`); hiçbir sütun
 * tanınmazsa `baslik_yok`; barkod ve stok kodunun ikisi de yoksa, adet ya da sayım zamanı yoksa eksik sütunun hatası. Mal
 * kabulde sayım zamanı aranmaz
 */
export function sayimBasliklariTani(basliklar: readonly (string | null | undefined)[], belge: DosyaBelgesi = "sayim"): SayimBaslikTanima {
  const okunan = belgeSutunlari(belge);
  const sutunlar: (SayimSutunu | null)[] = [];
  const yokSayilan: string[] = [];
  const yerler = new Map<SayimSutunu, number[]>();
  basliklar.forEach((ham, i) => {
    const b = (ham ?? "").replace(/﻿/g, "").trim();
    const taninan = b ? sayimBaslikSutunu(b) : null;
    const s = taninan && okunan.includes(taninan) ? taninan : null;
    if (b && !s) yokSayilan.push(b);
    if (s) yerler.set(s, [...(yerler.get(s) ?? []), i]);
    sutunlar.push(s);
  });
  const hatalar: SayimDosyaSorunu[] = [];
  for (const [s, y] of yerler) {
    if (y.length < 2) continue;
    const harfler = y.map(sutunHarfi).join(", ");
    hatalar.push(s === "zaman" ? sayimSorunu("zaman_iki_sutun", { param: { sutunlar: harfler } }) : sayimSorunu("cift_sutun", { param: { sutun: s, sutunlar: harfler } }));
  }
  if (!yerler.size) hatalar.push(sayimSorunu("baslik_yok"));
  else {
    if (!yerler.has("barkod") && !yerler.has("sku")) hatalar.push(sayimSorunu("kod_sutunu_yok"));
    if (!yerler.has("adet")) hatalar.push(sayimSorunu("adet_sutunu_yok"));
    if (okunan.includes("zaman") && !yerler.has("zaman")) hatalar.push(sayimSorunu("zaman_sutunu_yok"));
  }
  return { sutunlar, yokSayilan, hatalar };
}

/** Başlık satırının tanınan sütun sayısı (CSV'nin ayıracını seçmek için puan) */
export function sayimBaslikPuani(basliklar: readonly string[]): number {
  return basliklar.filter((b) => sayimBaslikSutunu(b) !== null).length;
}

/** Şablonun başlık satırı, şubenin dilinde (CSV; UTF-8 BOM'lu: tablo programı Türkçe harfleri doğru açsın) */
export function sayimDosyaSablonu(dil: string | null | undefined, belge: DosyaBelgesi = "sayim"): string {
  return `﻿${belgeSutunlari(belge).map((k) => SAYIM_SUTUN_ADLARI[k][dil === "en" ? "en" : "tr"]).join(",")}\r\n`;
}

// ---------------------------------------------------------------- Saat dilimi

const BICIMLEYICILER = new Map<string, Intl.DateTimeFormat>();
const FARKLAR = new Map<string, number>();

/** Saat diliminin o andaki farkı (ms; yerel − UTC), saat başına önbellekli */
function dilimFarki(an: number, saatDilimi: string): number {
  const anahtar = `${saatDilimi}|${Math.floor(an / 3_600_000)}`;
  const onceki = FARKLAR.get(anahtar);
  if (onceki !== undefined) return onceki;
  let f = BICIMLEYICILER.get(saatDilimi);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: saatDilimi, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    BICIMLEYICILER.set(saatDilimi, f);
  }
  const p = Object.fromEntries(f.formatToParts(new Date(an)).map((x) => [x.type, x.value]));
  const yerel = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour) % 24, Number(p.minute), Number(p.second));
  const fark = yerel - Math.floor(an / 1000) * 1000;
  if (FARKLAR.size > 10_000) FARKLAR.clear();
  FARKLAR.set(anahtar, fark);
  return fark;
}

/** Duvar saatinin (şubenin saat diliminde) anı: "13 Aralık 2026 09:30, Africa/Nairobi" → 06:30Z */
export function duvarSaatiAni(y: number, ay: number, gun: number, saat: number, dakika: number, saniye: number, saatDilimi: string): Date {
  const yerel = Date.UTC(y, ay - 1, gun, saat, dakika, saniye);
  const ilk = yerel - dilimFarki(yerel, saatDilimi);
  return new Date(yerel - dilimFarki(ilk, saatDilimi));
}

// ---------------------------------------------------------------- Hücreler

/** Okunan hücre ya da hatası */
type Okunan<T> = { deger: T } | { hata: SayimDosyaSorunu };

function gunGecerli(y: number, ay: number, gun: number): boolean {
  return ay >= 1 && ay <= 12 && gun >= 1 && gun <= new Date(Date.UTC(y, ay, 0)).getUTCDate();
}

function saatGecerli(saat: number, dakika: number, saniye: number): boolean {
  return saat >= 0 && saat <= 23 && dakika >= 0 && dakika <= 59 && saniye >= 0 && saniye <= 59;
}

const ISO_OFSETLI = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)$/i;
const ISO_YEREL = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:T|\s+)(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?$/i;
const GUN_ONCE = /^(\d{1,2})([./])(\d{1,2})\2(\d{4}),?(?:T|\s+)(\d{1,2}):(\d{2})(?::(\d{2}))?$/i;
const YALNIZ_TARIH = /^(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[./]\d{1,2}[./]\d{4})$/;

/**
 * Sayım zamanı hücresi. Metin: ISO 8601 ofsetli ya da `Z`'li (o an); ofsetsiz `YYYY-AA-GG SS:DD[:ss]` (T'li de),
 * `GG/AA/YYYY SS:DD[:ss]` ve `GG.AA.YYYY SS:DD[:ss]` şubenin saat diliminde (gün önce; 12'den büyük ay hata). Yalnız tarih
 * hata ("saati ekleyin"). XLSX tarih hücresi (`tarihSaatHam`) hücredeki duvar saatidir. Yıl 2000–2100 dışında geçersiz;
 * gelecek ve eski olma planda bakılır (şimdiye göre)
 */
export function sayimZamaniOku(h: HamHucre, saatDilimi: string): Okunan<Date> {
  const deger = hucreMetni(h).trim();
  const gecersiz = (): Okunan<Date> => ({ hata: sayimSorunu("zaman_gecersiz", { deger }) });
  if (h == null) return { hata: sayimSorunu("zaman_yok") };
  let an: Date | null = null;
  if (typeof h === "object" && "d" in h) {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}):(\d{2}))?$/.exec(h.d);
    if (!m) return gecersiz();
    if (m[4] === undefined) return { hata: sayimSorunu("zaman_saatsiz", { deger }) };
    const [y, ay, gun, sa, dk, sn] = m.slice(1, 7).map(Number);
    if (!gunGecerli(y, ay, gun) || !saatGecerli(sa, dk, sn)) return gecersiz();
    an = duvarSaatiAni(y, ay, gun, sa, dk, sn, saatDilimi);
  } else if (typeof h === "string") {
    const t = h.trim().replace(/\s+/g, " ");
    if (!t) return { hata: sayimSorunu("zaman_yok") };
    let m: RegExpExecArray | null;
    if ((m = ISO_OFSETLI.exec(t))) {
      const [y, ay, gun, sa, dk] = m.slice(1, 6).map(Number);
      const sn = Number(m[6] ?? 0);
      if (!gunGecerli(y, ay, gun) || !saatGecerli(sa, dk, sn)) return gecersiz();
      const ofset = m[7].toUpperCase();
      let farkDk = 0;
      if (ofset !== "Z") {
        const om = /^([+-])(\d{2}):?(\d{2})?$/.exec(ofset)!;
        const osa = Number(om[2]);
        const odk = Number(om[3] ?? 0);
        if (osa > 14 || odk > 59) return gecersiz();
        farkDk = (om[1] === "-" ? -1 : 1) * (osa * 60 + odk);
      }
      an = new Date(Date.UTC(y, ay - 1, gun, sa, dk, sn) - farkDk * 60_000);
    } else if ((m = ISO_YEREL.exec(t))) {
      const [y, ay, gun, sa, dk] = m.slice(1, 6).map(Number);
      const sn = Number(m[6] ?? 0);
      if (!gunGecerli(y, ay, gun) || !saatGecerli(sa, dk, sn)) return gecersiz();
      an = duvarSaatiAni(y, ay, gun, sa, dk, sn, saatDilimi);
    } else if ((m = GUN_ONCE.exec(t))) {
      const gun = Number(m[1]);
      const ay = Number(m[3]);
      const y = Number(m[4]);
      const sa = Number(m[5]);
      const dk = Number(m[6]);
      const sn = Number(m[7] ?? 0);
      if (ay > 12) return { hata: sayimSorunu("zaman_gun_ay", { deger }) };
      if (!gunGecerli(y, ay, gun) || !saatGecerli(sa, dk, sn)) return gecersiz();
      an = duvarSaatiAni(y, ay, gun, sa, dk, sn, saatDilimi);
    } else if (YALNIZ_TARIH.test(t)) {
      return { hata: sayimSorunu("zaman_saatsiz", { deger }) };
    } else return gecersiz();
  } else return gecersiz();
  const yil = an.getUTCFullYear();
  if (Number.isNaN(an.getTime()) || yil < AN_YIL_ARALIGI.en || yil > AN_YIL_ARALIGI.son) return gecersiz();
  return { deger: an };
}

/**
 * Adet hücresi: tam sayı 0…1.000.000 (sıfır planda uyarı). Sayı hücresi tam sayıysa kabul; metinde "12", "12.0" ve "12,00"
 * kabul. Eksi, kesirli ("2.5", "2,5"), binlik ayırıcılı ("1,200", "1.200", "1 200": hangisi olduğu belli değil) ve metin hata
 */
export function sayimAdediOku(h: HamHucre): Okunan<number> {
  const deger = hucreMetni(h).trim();
  const hata = (kod: SayimDosyaSorunKodu): Okunan<number> => ({ hata: sayimSorunu(kod, kod === "adet_cok" ? { param: { en: SATIR_TOPLAM_EN_COK }, deger } : { deger }) });
  const sinirli = (n: number): Okunan<number> => (n > SATIR_TOPLAM_EN_COK ? hata("adet_cok") : { deger: n });
  if (h == null) return { hata: sayimSorunu("adet_yok") };
  if (typeof h === "object") {
    if (!("n" in h) || !Number.isFinite(h.n)) return hata("adet_gecersiz");
    if (h.n < 0) return hata("adet_eksi");
    if (!Number.isInteger(h.n)) return hata("adet_kesirli");
    return sinirli(h.n);
  }
  const t = h.trim();
  if (!t) return { hata: sayimSorunu("adet_yok") };
  if (/^[-−(]\s*\d/.test(t)) return hata("adet_eksi");
  if (/^\d+$/.test(t)) return sinirli(Number(t));
  const sifirli = /^(\d+)[.,]0{1,2}$/.exec(t);
  if (sifirli) return sinirli(Number(sifirli[1]));
  if (/^\d{1,3}([.,   ]\d{3})+$/.test(t)) return hata("adet_binlik");
  if (/^\d*[.,]\d+$/.test(t)) return hata("adet_kesirli");
  return hata("adet_gecersiz");
}

/** Kod hücresi (barkod ya da stok kodu): görünmeyen karakterler atılır; sayı hücresi tam sayı olmalı (sıfır dolgusuyla) */
function kodOku(h: HamHucre, sutun: "barkod" | "sku", sayac: { sayi: number }): Okunan<string | null> {
  if (h == null) return { deger: null };
  if (typeof h === "string") {
    const t = aramaMetni(h);
    if (!t) return { deger: null };
    if (bilimselGosterimMi(t)) return { hata: sayimSorunu("bilimsel_gosterim", { deger: t }) };
    return { deger: t };
  }
  if ("n" in h) {
    if (!Number.isInteger(h.n) || h.n < 0 || h.n >= SAYI_KOD_SINIRI) return { hata: sayimSorunu("sayi_kod", { deger: hucreMetni(h) }) };
    sayac.sayi++;
    return { deger: h.g ? String(h.n).padStart(h.g, "0") : String(h.n) };
  }
  if ("u" in h && sutun === "barkod") return { hata: sayimSorunu("barkod_uzun", { param: { en: BARKOD_EN_COK } }) };
  return { hata: sayimSorunu("hucre_gecersiz", { param: { sutun }, deger: hucreMetni(h) }) };
}

/**
 * Bilinmeyen kod okutulabilir bir barkoda benziyor mu (mal kabulde yalnız böylesi ürününü bekler): içinde rakam olan,
 * barkodun karakterleriyle yazılmış, boşluksuz kod. Toplam satırı ("TOTAL"), hata değeri ("#N/A"), formül ya da metin işareti
 * (`="…"`, `'…`) ve ayırıcılı sayı ("8680001000017.0") değil. Boşlukla yazılmış kod yalnız geçerli bir GTIN'se
 */
export function okutulabilirKod(barkod: string, barkodNorm: string): boolean {
  if (/\s/.test(barkod) && !gtinMi(barkodNorm)) return false;
  if (!/\d/.test(barkodNorm) || kodKarakterHatasi(barkodNorm, "barkod", true)) return false;
  return !/^[#='"]/.test(barkodNorm) && !/^\d+(?:[.,]\d+)+$/.test(barkodNorm);
}

/** Boyu ve sağlaması tutan GTIN ya da UPC-E */
function gtinMi(kod: string): boolean {
  return (GTIN_BOYLARI as readonly number[]).includes(kod.length) && (gs1Tutar(kod) || upcEKarsiligi(kod) !== null);
}

/** Bölüm hücresi: serbest metin (boşluklar düzelir), en çok 40 karakter, yazdırılamayan karakter yok */
function bolumOku(h: HamHucre): Okunan<string | null> {
  if (h == null) return { deger: null };
  const ham = typeof h === "string" ? h : typeof h === "object" && "n" in h ? hucreMetni(h) : null;
  if (ham === null) return { hata: sayimSorunu("bolum_gecersiz", { param: { en: BOLUM_EN_COK }, deger: hucreMetni(h) }) };
  const t = metinYaz(ham);
  if (!t) return { deger: null };
  if (t.length > BOLUM_EN_COK || denetimKarakteriVar(t)) return { hata: sayimSorunu("bolum_gecersiz", { param: { en: BOLUM_EN_COK }, deger: t }) };
  return { deger: t };
}

// ---------------------------------------------------------------- Satırların okunması

/** Hücreleri okunmuş satır (katalogla eşlenmemiş) */
export interface OkunanSayimSatiri {
  /** Dosyadaki satır no (başlık 1) */
  satir: number;
  /** Barkod hücresinin metni (bozuk hücrede de; önizlemede görünür). Yalnız görünmeyen karakterli hücrede boş: stok koduna düşülür */
  barkodHam: string | null;
  /** Barkod (görünmeyen karakterleri atılmış; hücre bozuksa boş) ve katalogla eşlenen hali */
  barkod: string | null;
  barkodNorm: string | null;
  /** Barkod sayı hücresinden okundu (baştaki sıfırlar gitmiş olabilir) */
  barkodSayi: boolean;
  /** Stok kodunun saklanan hali (sayımda yalnız barkod boşsa eşlemede kullanılır; mal kabulde barkod tanınmazsa da) */
  sku: string | null;
  adet: number | null;
  an: Date | null;
  bolum: string | null;
  sorunlar: SayimDosyaSorunu[];
}

/**
 * Okunan tablonun satırları: tanınan sütunlarda boş olan satır atlanır (satır no dosyadakidir). Satır kalmazsa `veri_yok`.
 * Not: sayı olarak saklanmış barkod ya da stok kodu (baştaki sıfırlar gitmiş olabilir). Mal kabulde an okunmaz (boş).
 *
 * Birleştirilmiş adet hücresi bir kez yazılmış adettir: birleşimin öbür satırları onu yinelemez, sorunlu satırdır; birleşim ayrı
 * kodların satırlarını örtüyorsa adedin hangisinin olduğu belli değildir, asıl satır da sorunludur. Birleştirilmiş barkod,
 * zaman ve bölüm satır satır yinelenir (satırın kendi adedi varsa doğrudur)
 */
export function sayimSatirlariOku(
  tablo: Pick<OkunanTablo, "satirlar" | "birlesik">,
  sutunlar: readonly (SayimSutunu | null)[],
  saatDilimi: string,
  belge: DosyaBelgesi = "sayim",
): { satirlar: OkunanSayimSatiri[]; notlar: SayimDosyaSorunu[] } | { hata: SayimDosyaSorunu } {
  const yer = (k: SayimSutunu) => sutunlar.indexOf(k);
  const y = { barkod: yer("barkod"), sku: yer("sku"), adet: yer("adet"), zaman: yer("zaman"), bolum: yer("bolum") };
  const hucre = (h: readonly HamHucre[], i: number): HamHucre => (i < 0 ? null : (h[i] ?? null));
  const sayac = { sayi: 0 };
  const satirlar: OkunanSayimSatiri[] = [];
  /** Adedi yukarıdaki satırla birleşik satırlar: satır, asıl hücrenin satırı */
  const birlesikler: [OkunanSayimSatiri, number][] = [];
  for (const [no, h] of tablo.satirlar) {
    const c = { barkod: hucre(h, y.barkod), sku: hucre(h, y.sku), adet: hucre(h, y.adet), zaman: hucre(h, y.zaman), bolum: hucre(h, y.bolum) };
    if (Object.values(c).every((x) => x === null || (typeof x === "string" && !x.trim()))) continue;
    const sorunlar: SayimDosyaSorunu[] = [];
    const al = <T>(r: Okunan<T>, yoksa: T): T => {
      if ("hata" in r) {
        sorunlar.push(r.hata);
        return yoksa;
      }
      return r.deger;
    };
    const barkodOkunan = kodOku(c.barkod, "barkod", sayac);
    const barkod = al(barkodOkunan, null);
    const barkodNorm = barkod ? okutmaBarkodu(barkod) : null;
    if (barkod && (barkod.length > BARKOD_EN_COK || (barkodNorm?.length ?? 0) > BARKOD_EN_COK)) sorunlar.push(sayimSorunu("barkod_uzun", { param: { en: BARKOD_EN_COK } }));
    const skuHam = al(kodOku(c.sku, "sku", sayac), null);
    const sku = skuHam ? urunKoduYaz(skuHam) : null;
    if (!barkod && !sku && !sorunlar.length) sorunlar.push(sayimSorunu("kod_yok"));
    const asilSatir = tablo.birlesik?.get(no)?.get(y.adet);
    const adet = al<number | null>(asilSatir === undefined ? sayimAdediOku(c.adet) : { hata: sayimSorunu("adet_birlesik") }, null);
    const an = belge === "sayim" ? al(sayimZamaniOku(c.zaman, saatDilimi), null) : null;
    const bolum = al(bolumOku(c.bolum), null);
    // Yalnız görünmeyen karakterli hücre (sıfır genişlikli boşluk, yumuşak tire) boş sayılır: ürün stok koduyla eşlenir
    const barkodHam = barkod !== null || "hata" in barkodOkunan ? hucreMetni(c.barkod).trim() || null : null;
    const barkodSayi = barkod !== null && typeof c.barkod === "object";
    const satir: OkunanSayimSatiri = { satir: no, barkodHam, barkod, barkodNorm, barkodSayi, sku, adet, an, bolum, sorunlar };
    satirlar.push(satir);
    if (asilSatir !== undefined) birlesikler.push([satir, asilSatir]);
  }
  const satirNo = new Map(birlesikler.length ? satirlar.map((x) => [x.satir, x]) : []);
  for (const [x, asil] of birlesikler) {
    const ust = satirNo.get(asil);
    const kod = (r: OkunanSayimSatiri) => r.barkodNorm ?? r.barkodHam ?? r.sku;
    // Kodu olmayan satır üsttekinin devamıdır (açıklama satırı): adet asıl satırındır
    if (ust && kod(x) && kod(ust) !== kod(x) && !ust.sorunlar.some((s) => s.kod === "adet_birlesik")) ust.sorunlar.push(sayimSorunu("adet_birlesik"));
  }
  if (!satirlar.length) return { hata: sayimSorunu("veri_yok") };
  return { satirlar, notlar: sayac.sayi ? [sayimSorunu("sayi_hucresi_kod", { param: { sayi: sayac.sayi } })] : [] };
}

// ---------------------------------------------------------------- Plan

/** Katalogdaki ürün (kör sayım: stok, fiyat ve maliyet yok) */
export interface PlanUrunu {
  id: number;
  ad: string;
  satisBirimi: string | null;
  kategoriYolu: string | null;
  /** Mal kabulde: arşivdeki ürün Tamamla'yı durdurur (telefonun okutmasında da) */
  arsivde?: boolean;
}

/** Dosyanın bu belgeye önceden yazılmış olayı, belgede durduğu gibi */
export interface OncekiOlay {
  /** Dosyayla birlikte geri alındı: satır bir sonraki kuşak kimlikle yeniden yazılır */
  geriAlindi: boolean;
  /**
   * Elle değişti (tek satırı başka cihaz geri aldı ya da adedini düzeltti): dosya onu yeniden yazmaz, yoksa düzeltilen satır
   * ikinci kez eklenirdi
   */
  elle: boolean;
  /** Olayın ürünü (null: ürününü bekliyor) ve barkodu (null: stok koduyla eşlenmişti) */
  urun: PlanUrunu | null;
  barkod: string | null;
}

/** Planın bağlamı: veri katmanı okur (önizlemede kilitsiz, uygulamada kilit altında) */
export interface SayimPlanBaglami {
  /** Normalleştirilmiş barkod → ürün (şubenin kataloğu, arşivdeki ürün dahil) */
  barkodla: ReadonlyMap<string, PlanUrunu>;
  /** Saklanan stok kodu → ürün */
  skuyla: ReadonlyMap<string, PlanUrunu>;
  /** Belgede ürün başına okutmaların toplamı: bütün olaylar ve bu dosyanınkiler dışındakiler */
  mevcut: ReadonlyMap<number, { toplam: number; baska: number }>;
  /** Kategori sayımının kategori yolları (tam sayımda null) */
  kapsam: readonly string[] | null;
  /** Bu dosyanın bu belgede önceden yazılmış olayları (kimliğiyle) */
  oncekiler: ReadonlyMap<string, OncekiOlay>;
  /** Satırın belirleyici olay kimliği (sunucu: `uuidBicimi(sha256(olayKimligiTohumu(…)))`) */
  kimlik: (satir: number, kusak: number) => string;
  /** Sunucunun şimdisi (gelecek ve eski an buna göre) */
  simdi: Date;
  /**
   * Yalnız mal kabulde: ürününü bekleyen kodların (normalleştirilmiş barkod) belgedeki toplamı. Verilirse bilinmeyen barkodlu
   * satır yazılır ve bekler, satırda an aranmaz
   */
  bekleyenler?: ReadonlyMap<string, { toplam: number; baska: number }>;
}

export type SatirDurumu = "gecerli" | "uyari" | "hata";

/** Önizlemenin satırı (istemciye gider; kör sayım: beklenen, fark, stok, maliyet, fiyat yok) */
export interface SayimDosyaSatiri {
  satir: number;
  /** Dosyadaki kod: barkod, barkod boşsa stok kodu */
  kod: string | null;
  kodTuru: "barkod" | "sku" | null;
  /** Eşlenen ürünün adı */
  ad: string | null;
  adet: number | null;
  /** Sayım anı (ISO, UTC); ekran şubenin saat diliminde yazar */
  an: string | null;
  bolum: string | null;
  durum: SatirDurumu;
  /** Belgeye yeni olay olarak yazılır */
  yazilir: boolean;
  /** Aynı dosyanın bu satırı bu sayıma önceden yüklendi: yeniden yazılmaz */
  onceden: boolean;
  sorunlar: SayimDosyaSorunu[];
}

/** Planın satırı: önizlemenin satırı ve yazımın alanları */
export interface PlanSatiri extends SayimDosyaSatiri {
  /** Olayın belirleyici kimliği (yazılır ya da önceden yazıldıysa) */
  id: string | null;
  urunId: number | null;
  /** Olayın barkodu (barkodlu satırda dosyadaki; stok koduyla eşlenen satırda boş, ürün kimliği yeter) */
  barkod: string | null;
  /** Yalnız mal kabulde yazılacak satırda: ürünün ya da bekleyen barkodun belgede başka kaynaktan duran adedi (öze girer) */
  ustune?: number;
}

export interface SayimDosyaSayilari {
  /** Okunan (boş olmayan) satır */
  satir: number;
  gecerli: number;
  uyari: number;
  hata: number;
  /** Yazılacak satır (yeni olay) */
  yazilacak: number;
  /** Bu dosyadan önceden yazılmış satır */
  onceden: number;
  /** Adedi sıfır olan (yazılmayan, hata sayılmayan) satır */
  sifir: number;
  /** Yazılmayan satır (hatalı ve sıfır; önceden yazılmışlar hariç) */
  atlanan: number;
  /** Yazılacak satırların farklı ürünü, toplam adedi ve birden çok satırda geçen ürünü (toplanır; mal kabulde bekleyen barkod da) */
  urun: number;
  adet: number;
  cokSatirli: number;
  /** Yalnız mal kabulde: belgeye yazılan (ya da önceden yazılmış) satırlardaki katalogda olmayan farklı barkod */
  bekleyen?: number;
  /** Yazılacak satırların en erken ve en geç sayım anı (ISO) */
  enErken: string | null;
  enGec: string | null;
}

export interface SayimPlani {
  satirlar: PlanSatiri[];
  sayilar: SayimDosyaSayilari;
  /** Planın dosya hatası: belgenin ürün sınırı aşılıyor (önizleme ve uygulama durur) */
  dosyaHatasi: SayimDosyaSorunu | null;
}

function satirDurumu(sorunlar: readonly SayimDosyaSorunu[]): SatirDurumu {
  return sorunlar.some((s) => s.seviye === "hata") ? "hata" : sorunlar.length ? "uyari" : "gecerli";
}

/**
 * Bu dosyadan önceden yazılmış satır: yeniden yazılmaz ve belgedeki olayıyla anlatılır. Katalog yüklemeden sonra değişmiş
 * olabilir; satır bugünkü eşlemeyle gösterilseydi ekran belgede bekleyen okutmayı eşlenmiş, belgede duran adedi yazılmamış
 * gösterirdi. Tamamla'yı durduran hâli uyarıdır: ürününü bekliyor (`bekleyen`: kodu), ürünü artık adetle sayılmıyor ya da
 * arşivde. Elle geri alınmış satırın kodu belgede hâlâ bekliyorsa (adedi düzeltilmiş) o da söylenir
 */
function oncedenYazilmis(o: OkunanSayimSatiri, onceki: OncekiOlay, id: string, b: SayimPlanBaglami): { satir: PlanSatiri; bekleyen: string | null } {
  const malKabul = b.bekleyenler !== undefined;
  const { urun } = onceki;
  const kod = okutmaBarkodu(onceki.barkod);
  const bekleyen = !urun && kod && (!onceki.elle || (b.bekleyenler?.get(kod)?.toplam ?? 0) > 0) ? kod : null;
  const bugun = kod ? b.barkodla.get(kod) : undefined;
  const skuUrunu = malKabul && o.barkod && o.sku ? b.skuyla.get(o.sku) : undefined;
  const sorunlar: SayimDosyaSorunu[] = [];
  if (onceki.elle) sorunlar.push(sayimSorunu("elle_degisti"));
  if (bekleyen !== null) sorunlar.push(sayimSorunu(bugun && !adetleSayilir(bugun.satisBirimi) ? "onceden_adetle_degil" : "bekliyor_onceden", { deger: onceki.barkod! }));
  if (urun) {
    if (!adetleSayilir(urun.satisBirimi)) sorunlar.push(sayimSorunu("onceden_adetle_degil"));
    if (malKabul && urun.arsivde) sorunlar.push(sayimSorunu("arsivdeki_urun"));
    if (malKabul && o.barkod && onceki.barkod === null && !b.barkodla.has(o.barkodNorm ?? "")) sorunlar.push(sayimSorunu("sku_ile_eslesti", { deger: o.barkod }));
    if (onceki.barkod !== null && skuUrunu && skuUrunu.id !== urun.id) sorunlar.push(sayimSorunu("sku_baska_urun", { param: { sku: o.sku!, ad: skuUrunu.ad } }));
    if (b.kapsam && !b.kapsam.some((k) => kategoriOnekiTutar(urun.kategoriYolu, k))) sorunlar.push(sayimSorunu("kapsam_disi"));
  }
  if (o.an && o.an.getTime() < b.simdi.getTime() - SAYIM_DOSYA_ESKI_MS) sorunlar.push(sayimSorunu("zaman_eski"));
  return {
    bekleyen,
    satir: {
      satir: o.satir,
      kod: onceki.barkod ?? o.sku,
      kodTuru: onceki.barkod !== null ? "barkod" : "sku",
      ad: urun?.ad ?? null,
      adet: o.adet,
      an: o.an ? o.an.toISOString() : null,
      bolum: o.bolum,
      durum: satirDurumu(sorunlar),
      yazilir: false,
      onceden: true,
      sorunlar: sorunlar.slice(0, SATIR_SORUN_EN_COK),
      id,
      urunId: urun?.id ?? null,
      barkod: onceki.barkod,
    },
  };
}

/**
 * Satırların planı (önizleme ve uygulama aynısını kurar). Satır sırasıyla: okuma hataları, katalogla eşleme (barkod; barkod
 * boşsa stok kodu; bulunmazsa "bilinmeyen"), birim (adetle sayılmayan hata), an (gelecek hata, bir yıldan eski uyarı), sıfır
 * (uyarı, yazılmaz), kategori sayımının dışı (uyarı: telefon da okutmayı kabul eder, onayda "bölümün dışında" işaretlenir),
 * belirleyici kimlik (aynı dosyanın önceden yazılmış satırı yeniden yazılmaz), ürünün belgedeki toplamı (önceki olaylar dahil
 * 1.000.000'u aşan satır hata), başka kaynaktan zaten sayılmış ürün (uyarı: dosya üstüne ekler). Aynı ürün birden çok satırda
 * olabilir (bölüm bölüm sayılmış): toplanır. Yükleme belgenin ürün sayısını 12.000'in üstüne çıkarırsa dosya hatası.
 *
 * Mal kabulde (`bekleyenler` verilir) bilinmeyen barkod okutmanın kuralındadır: ürünsüz yazılır, ürün tanıtılınca kendiliğinden
 * bağlanır, o zamana dek Tamamla'yı durdurur (uyarı); toplam sınırı bekleyen kodda da işler. Beklemeden önce satırın stok koduna
 * bakılır: ürün oradan bulunursa satır ona yazılır (uyarı: barkodu ürüne tanıtın). Okutulamayan metin ve sayı hücresinde bozulmuş
 * olabilecek kod hiçbir ürünle eşleşemeyeceği için beklemez (hata). Barkod ile stok kodu ayrı ürünlerinse barkodunki yazılır (uyarı).
 *
 * Bu dosyadan önceden yazılmış satır bugünkü katalogla yeniden eşlenmez, belgedeki olayıyla anlatılır (`oncedenYazilmis`)
 */
export function sayimDosyaPlani(okunan: readonly OkunanSayimSatiri[], b: SayimPlanBaglami): SayimPlani {
  const simdi = b.simdi.getTime();
  const malKabul = b.bekleyenler !== undefined;
  /** Belgedeki toplamlar, dosyanın önceki satırlarıyla: ürün kimliği ya da bekleyen kod */
  const toplamlar = new Map<number | string, number>();
  const satirlar: PlanSatiri[] = [];
  const bekleyenKodlar = new Set<string>();
  for (const o of okunan) {
    // Geri alınmış kimliğin yerine sonraki kuşak (dosya geri alınıp yeniden yüklendiyse)
    let kusak = 0;
    let kimlik = b.kimlik(o.satir, kusak);
    while (b.oncekiler.get(kimlik)?.geriAlindi && kusak < 1000) kimlik = b.kimlik(o.satir, ++kusak);
    const onceki = b.oncekiler.get(kimlik);
    if (onceki) {
      const x = oncedenYazilmis(o, onceki, kimlik, b);
      satirlar.push(x.satir);
      if (x.bekleyen !== null) bekleyenKodlar.add(x.bekleyen);
      continue;
    }
    const sorunlar = [...o.sorunlar];
    // Barkod hücresi doluysa ürün barkodla bulunur (hücre bozuksa sorunu zaten yazıldı); boşsa stok koduyla. Güvence: barkodsuz
    // ve sorunsuz satır "geçerli ama yazılmaz" kalmaz, nedeni yazılır
    let kodTuru: "barkod" | "sku" | null = o.barkodHam !== null ? "barkod" : o.sku ? "sku" : null;
    let urun: PlanUrunu | null = null;
    /** Mal kabulde ürününü bekleyecek barkod (normalleştirilmiş) */
    let bekleyen: string | null = null;
    if (kodTuru === "barkod") {
      if (o.barkod && o.barkodNorm && !sorunlar.some((s) => s.kod === "barkod_uzun")) {
        urun = b.barkodla.get(o.barkodNorm) ?? null;
        const skuUrunu = malKabul && o.sku ? (b.skuyla.get(o.sku) ?? null) : null;
        if (urun && skuUrunu && skuUrunu.id !== urun.id) sorunlar.push(sayimSorunu("sku_baska_urun", { param: { sku: o.sku!, ad: skuUrunu.ad } }));
        else if (!urun && skuUrunu) {
          urun = skuUrunu;
          kodTuru = "sku";
          sorunlar.push(sayimSorunu("sku_ile_eslesti", { deger: o.barkod }));
        } else if (!urun && !malKabul) sorunlar.push(sayimSorunu("bilinmeyen_barkod", { deger: o.barkod }));
        else if (!urun && !okutulabilirKod(o.barkod, o.barkodNorm)) sorunlar.push(sayimSorunu("barkod_degil", { deger: o.barkod }));
        else if (!urun && o.barkodSayi && !gtinMi(o.barkodNorm)) sorunlar.push(sayimSorunu("sayi_kod", { deger: o.barkod }));
        else if (!urun) bekleyen = o.barkodNorm;
      } else if (!o.barkod && !sorunlar.some((s) => s.seviye === "hata")) sorunlar.push(sayimSorunu("kod_yok"));
    } else if (o.sku) {
      urun = b.skuyla.get(o.sku) ?? null;
      if (!urun) sorunlar.push(sayimSorunu("bilinmeyen_sku", { deger: o.sku }));
    }
    if (urun && !adetleSayilir(urun.satisBirimi)) sorunlar.push(sayimSorunu("adetle_sayilmiyor"));
    if (o.an) {
      const t = o.an.getTime();
      if (t > simdi + SAYIM_DOSYA_GELECEK_PAYI_MS) sorunlar.push(sayimSorunu("zaman_gelecek"));
      else if (t < simdi - SAYIM_DOSYA_ESKI_MS) sorunlar.push(sayimSorunu("zaman_eski"));
    }
    if (o.adet === 0) sorunlar.push(sayimSorunu("adet_sifir"));
    let yazilir = false;
    let ustune: number | undefined;
    const hataYok = () => !sorunlar.some((s) => s.seviye === "hata");
    const kaynak = urun ? { anahtar: urun.id, mevcut: b.mevcut.get(urun.id) } : bekleyen !== null ? { anahtar: bekleyen, mevcut: b.bekleyenler?.get(bekleyen) } : null;
    if (kaynak && o.adet && (o.an || malKabul) && hataYok()) {
      if (bekleyen !== null) sorunlar.push(sayimSorunu("bekleyen_barkod", { deger: o.barkod! }));
      if (malKabul && urun?.arsivde) sorunlar.push(sayimSorunu("arsivdeki_urun"));
      if (urun && b.kapsam && !b.kapsam.some((k) => kategoriOnekiTutar(urun!.kategoriYolu, k))) sorunlar.push(sayimSorunu("kapsam_disi"));
      const toplam = (toplamlar.get(kaynak.anahtar) ?? kaynak.mevcut?.toplam ?? 0) + o.adet;
      if (toplam > SATIR_TOPLAM_EN_COK) sorunlar.push(sayimSorunu("toplam_cok", { param: { en: SATIR_TOPLAM_EN_COK } }));
      else {
        toplamlar.set(kaynak.anahtar, toplam);
        yazilir = true;
        // Stok koduyla eşlenen satırın barkodu belgede hâlâ bekliyorsa o adet de aynı üründür
        const bekleyenBaska = malKabul && urun && o.barkodNorm ? (b.bekleyenler?.get(o.barkodNorm)?.baska ?? 0) : 0;
        const baska = (kaynak.mevcut?.baska ?? 0) + bekleyenBaska;
        if (baska > 0) sorunlar.push(sayimSorunu("zaten_sayilmis", { param: { sayilan: baska } }));
        if (malKabul) ustune = baska;
        if (bekleyen !== null) bekleyenKodlar.add(bekleyen);
      }
    }
    satirlar.push({
      satir: o.satir,
      kod: kodTuru === "barkod" ? (o.barkod ?? o.barkodHam) : o.sku,
      kodTuru,
      ad: urun?.ad ?? null,
      adet: o.adet,
      an: o.an ? o.an.toISOString() : null,
      bolum: o.bolum,
      durum: satirDurumu(sorunlar),
      yazilir,
      onceden: false,
      sorunlar: sorunlar.slice(0, SATIR_SORUN_EN_COK),
      id: yazilir ? kimlik : null,
      urunId: urun?.id ?? null,
      barkod: kodTuru === "barkod" ? o.barkod : null,
      ...(ustune === undefined ? {} : { ustune }),
    });
  }
  const yazilacak = satirlar.filter((x) => x.yazilir);
  const satirSayisi = new Map<number, number>();
  const kodSatirSayisi = new Map<string, number>();
  for (const x of yazilacak) {
    const kod = okutmaBarkodu(x.barkod);
    if (x.urunId !== null) satirSayisi.set(x.urunId, (satirSayisi.get(x.urunId) ?? 0) + 1);
    else if (kod) kodSatirSayisi.set(kod, (kodSatirSayisi.get(kod) ?? 0) + 1);
  }
  const anlar = yazilacak.flatMap((x) => (x.an ? [x.an] : [])).sort();
  const sayilar: SayimDosyaSayilari = {
    satir: satirlar.length,
    gecerli: satirlar.filter((x) => x.durum === "gecerli").length,
    uyari: satirlar.filter((x) => x.durum === "uyari").length,
    hata: satirlar.filter((x) => x.durum === "hata").length,
    yazilacak: yazilacak.length,
    onceden: satirlar.filter((x) => x.onceden).length,
    sifir: satirlar.filter((x) => x.adet === 0 && x.durum !== "hata").length,
    atlanan: satirlar.filter((x) => !x.yazilir && !x.onceden).length,
    urun: satirSayisi.size,
    adet: yazilacak.reduce((n, x) => n + (x.adet ?? 0), 0),
    cokSatirli: [...satirSayisi.values(), ...kodSatirSayisi.values()].filter((n) => n > 1).length,
    enErken: anlar[0] ?? null,
    enGec: anlar[anlar.length - 1] ?? null,
    ...(malKabul ? { bekleyen: bekleyenKodlar.size } : {}),
  };
  // Belgenin ürün sayısı: sayılmış (toplamı sıfır olmayan) ürünler ve dosyanın yeni ürünleri
  const belgede = new Set<number | string>();
  for (const [u, m] of [...b.mevcut, ...(b.bekleyenler ?? [])]) if (m.toplam !== 0) belgede.add(u);
  for (const u of [...satirSayisi.keys(), ...bekleyenKodlar]) belgede.add(u);
  const dosyaHatasi = belgede.size > BELGE_SATIR_EN_COK ? sayimSorunu("belge_satir_cok", { param: { en: BELGE_SATIR_EN_COK } }) : null;
  return { satirlar, sayilar, dosyaHatasi };
}

/**
 * Planın kararlı özü (sunucu sha256'sını alır; önizleme istemciye verir, uygulama kilit altında yeniden kurduğu planınkiyle
 * karşılaştırır): belge, sürümü, dosyanın sha256'sı, planın dosya hatası ve her satırın yazılıp yazılmadığı, önceden yazılıp
 * yazılmadığı, kimliği, ürünü, barkodu, adedi, anı, bölümü ve hata kodları. Uyarılar (zaten sayılmış, bölüm dışı, eski an)
 * yazılanı değiştirmez, öze girmez: telefonlar okuturken önizleme boşuna bayatlamaz. Mal kabulde üstüne ekleme stoğu büyütür:
 * dosyadaki ürünün ya da barkodun belgede duran adedi (`ustune`) ve dosyanın eklendiği öbür belgeler (`baskaBelgeler`) öze girer;
 * önizlemeden sonra değişirlerse dosya yazılmaz, yeni önizleme uyarır (dosyada olmayan ürünün okutması bayatlatmaz)
 */
export function sayimPlanOzu(p: SayimPlani, k: { belgeId: number; surum: number; dosyaOzeti: string; baskaBelgeler?: readonly number[] }): string {
  const satirlar = p.satirlar.map((x) => [
    x.satir,
    x.yazilir ? 1 : 0,
    x.onceden ? 1 : 0,
    x.id,
    x.urunId,
    x.barkod,
    x.adet,
    x.an,
    x.bolum,
    x.sorunlar.filter((s) => s.seviye === "hata").map((s) => s.kod),
    ...(x.ustune === undefined ? [] : [x.ustune]),
  ]);
  return JSON.stringify(["kp48c-1", k.belgeId, k.surum, k.dosyaOzeti, p.dosyaHatasi?.kod ?? null, satirlar, ...(k.baskaBelgeler?.length ? [k.baskaBelgeler] : [])]);
}

/** Önizlemenin satır sırası: önce hatalı, sonra (mal kabulde) ürününü bekleyecek kodlar, uyarılı, geçerli; her birinde dosyadaki sırayla */
export function onizlemeSirasi<T extends Pick<SayimDosyaSatiri, "durum" | "satir"> & { sorunlar?: readonly SayimDosyaSorunu[] }>(satirlar: readonly T[]): T[] {
  const sira: Record<SatirDurumu, number> = { hata: 0, uyari: 2, gecerli: 3 };
  const yer = (x: T) => (x.durum === "uyari" && x.sorunlar?.some((p) => p.kod === "bekleyen_barkod" || p.kod === "bekliyor_onceden") ? 1 : sira[x.durum]);
  return [...satirlar].sort((a, b) => yer(a) - yer(b) || a.satir - b.satir);
}

// ---------------------------------------------------------------- Veri katmanının yanıtları (istemci türleri)

/** Önizleme: dosya adı, planın özeti (uygulama bununla gider), sayılar, dosya notları ve satırlar (önce sorunlular) */
export interface SayimDosyaOnizlemesi {
  tur: "onizleme";
  dosyaAdi: string;
  ozet: string;
  sayilar: SayimDosyaSayilari;
  notlar: SayimDosyaSorunu[];
  satirlar: SayimDosyaSatiri[];
}

/** Dosya hatası: satır önizlemesi yok */
export interface SayimDosyaHatasi {
  tur: "dosya_hatasi";
  dosyaAdi: string;
  hatalar: SayimDosyaSorunu[];
}

export type SayimDosyaOnizlemeSonucu = SayimDosyaOnizlemesi | SayimDosyaHatasi;

/** Yüklemenin sonucu: yazılan, aynı dosyadan önceden yüklenmiş ve atlanan (hatalı ve sıfır) satır; dosyanın cihaz anahtarı */
export interface SayimDosyaSonucu {
  dosyaAdi: string;
  cihaz: string;
  yazilan: number;
  onceden: number;
  atlanan: number;
  /** Yalnız mal kabulde: dosyanın ürününü bekleyen farklı barkodu */
  bekleyen?: number;
}

/** Sayıma yüklenmiş dosya: adı, son yükleyen ve anı, sayılan (geri alınmamış) ve geri alınmış satırı */
export interface SayimDosyasi {
  cihaz: string;
  dosyaAdi: string;
  yukleyen: string | null;
  an: string | null;
  satir: number;
  geriAlinan: number;
  durum: "yuklendi" | "geri_alindi";
}

/**
 * Eylemin ret kodları: ekran şubenin dilindeki metni ve tepkisini koddan seçer ("degisti" yeniden önizletir, "atla" atlama
 * kutusunu gösterir, "kapali" sayıma döndürür). "genel" veri katmanının öbür cümlesidir
 */
export const SAYIM_DOSYA_HATA_KODLARI = ["genel", "degisti", "atla", "kapali", "acilis_degil", "yetki_yok", "belge_yok", "dosya_yok", "dosya_secin", "yazilacak_yok"] as const;
export type SayimDosyaHataKodu = (typeof SAYIM_DOSYA_HATA_KODLARI)[number];

/** Geri almanın sonucu (ikinci geri alma etkisiz: 0) */
export interface SayimDosyaGeriAlma {
  dosyaAdi: string;
  geriAlinan: number;
}
