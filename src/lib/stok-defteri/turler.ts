/**
 * Sürekli stok defterinin türleri (docs/STOK-DEFTERI.md, tasarım docs/planlar/surekli-stok.md §4). Saf: veritabanı yok.
 *
 * Miktarlar her yerde malzemenin KENDİ birimindedir (gr, ml, adet, dilim); sayım birimine (KG, LT, ADET, DİLİM) yalnız
 * ekranda çevrilir (birim.ts). Değerler KDV hariç TL'dir ve yuvarlanmaz (EX1 §1: stok/FIFO ara hesaptır).
 */
import type { Unit } from "@/lib/calc/types";
import type { Dil } from "@/lib/dil";
import { defterMetin } from "./defter-metin";

/** Eldeki stok ekranının adresi (Stok sayımı'nın alt ekranı; menüde ayrı satır yok, tasarım §11) */
export const STOCK_LEDGER_PATH = "/panel/sayim/eldeki";

/** Geçmiş dönem defter raporunun adresi (iki tam sayım arası; ST1-5a, yalnız yönetici) */
export const STOCK_PERIOD_PATH = "/panel/sayim/gecmis-donem";

/** Hareket türleri (tasarım §4.3). ST1-1 yalnız `baslangic` üretir; öbürleri sonraki PR'larda gelir */
export const LEDGER_MOVE_KINDS = [
  "baslangic",
  "fatura",
  "iade",
  "giris",
  "transfer_giris",
  "transfer_cikis",
  "satis",
  "fire",
  "online",
  "zayi",
  "ikram",
  "iptal",
  "duzeltme",
  "sayim_farki",
] as const;
export type LedgerMoveKind = (typeof LEDGER_MOVE_KINDS)[number];

/** Ekranda hareket türünün adı */
export const ledgerMoveLabel = (dil: Dil = "tr"): Record<LedgerMoveKind, string> => {
  const m = defterMetin(dil);
  return {
    baslangic: m.turler.baslangicSayimi,
    fatura: m.turler.fatura,
    iade: m.turler.iadeFaturasi,
    giris: m.turler.malGirisi,
    transfer_giris: m.turler.transferGelen,
    transfer_cikis: m.turler.transferGiden,
    satis: m.turler.satis,
    fire: m.turler.firePayi,
    online: m.turler.onlineSiparis,
    zayi: m.turler.zayi,
    ikram: m.turler.ikram,
    iptal: m.turler.hazirlanipIptal,
    duzeltme: m.turler.duzeltme,
    sayim_farki: m.turler.sayimFarki,
  };
};
export const LEDGER_MOVE_LABEL = ledgerMoveLabel();

/**
 * Dönemin durumu: `acik` defter yazıyor; `muhurlu` sayımla kapandı (ST1-6); `durduruldu` yönetici Sürekli stoğu durdur
 * dedi (dönem okunur kalır, yeniden başlatma yalnız daha yeni bir tam sayımla)
 */
export const LEDGER_PERIOD_STATUSES = ["acik", "muhurlu", "durduruldu"] as const;
export type LedgerPeriodStatus = (typeof LEDGER_PERIOD_STATUSES)[number];

/** Katman (parti): aynı birim maliyetli miktar. Kuyruğun başı en eskidir (FIFO) */
export interface LedgerLayer {
  /** Kalan miktar, malzemenin kendi biriminde */
  qty: number;
  /** Birim maliyet, malzemenin kendi biriminde (₺/gr, ₺/ml, ₺/adet), KDV hariç */
  unitCost: number;
  /** Katmanın deftere girdiği gün (YYYY-MM-DD); başlangıç katmanlarında dönemin ilk günü */
  date: string;
  /** Katmanı açan hareket */
  kind: LedgerMoveKind;
  /** Kaynağın kimliği: "fatura:12", "sayim:2026-10" (FIFO başlangıcından önceki sayımdan taşınan), boş */
  ref: string | null;
  /** Fiyat tahmini: faturası bulunamadı (ay sonu fiyatı) ya da tutarsız giriş (son alış fiyatı) */
  estimated: boolean;
}

/** Deftere giren hareket (yürüyüşün girdisi) */
export interface LedgerMoveInput {
  date: string;
  kind: LedgerMoveKind;
  /** İşaretli miktar, malzemenin kendi biriminde: giriş artı, çıkış eksi */
  qty: number;
  /** Girişin birim maliyeti (artı harekette zorunlu; çıkışta yok sayılır: çıkış FIFO ile değerlenir) */
  unitCost?: number;
  ref?: string | null;
  /** Girişin fiyatı tahmini mi (katmana geçer) */
  estimated?: boolean;
}

/** Yürüyüşten çıkan hareket: FIFO değeriyle (girişte artı, çıkışta eksi) */
export interface LedgerMove extends LedgerMoveInput {
  value: number;
  /** Çıkışın katman kalmadığı için eksik partiden karşılanan miktarı (o an hâlâ kapanmamış kısmı) */
  shortQty: number;
}

/** Başlangıç sayımının bir malzemesi: açılış katmanları ve değeri */
export interface OpeningLine {
  ingredientId: number;
  name: string;
  /** Sayım grubu (Ambalaj, Kahve & Çay…) */
  group: string;
  /**
   * Malzemenin kendi birimi, sayım anında: sayımın çarpanından çıkar (birim.ts unitAtCount); bugünkü birim başka ailedeyse
   * malzeme "yeniden sayılmalı"
   */
  unit: Unit;
  /** Sayım birimi (KG, LT, ADET, DİLİM) ve çarpanı, sayıldığı andaki */
  countUnit: string;
  factor: number;
  /** Sayılan miktar, malzemenin kendi biriminde */
  qty: number;
  /** Açılış katmanları, en eskiden yeniye */
  layers: LedgerLayer[];
  /** Stok sayımı'ndaki tutarı (KDV hariç); katmanların toplamıyla aynı */
  value: number;
  /** Ay sonu fiyatı, malzemenin kendi biriminde (katman kalmayınca eksik parti bununla değerlenir) */
  fallbackUnit: number;
}

/**
 * Defterin izlemediği ama Stok sayımı tutarına giren kalem: su ve buz (faturası yok, miktar olarak izlenmez; §5.6) ve
 * "Listede olmayanlar" (malzeme kaydı yok). Değerleri açılış değerine girer, hareket görmez
 */
export interface OpeningExtra {
  name: string;
  /** Sayım birimi ya da ek kalemin birimi */
  unit: string;
  qty: number;
  value: number;
  reason: "su" | "listede-yok";
}

/** Bir dönemin açılışı: başlangıç sayımının FIFO katmanları (şube kipinde) */
export interface LedgerOpening {
  /** Dönemi açan sayımın ayı (YYYY-MM) */
  month: string;
  /** Dönemin ilk iş günü (YYYY-MM-DD) */
  startsOn: string;
  lines: OpeningLine[];
  extras: OpeningExtra[];
  /** Açılış değeri: şubenin Stok sayımı tutarı (malzemeler + izlenmeyenler) */
  value: number;
  /** Sayım tamam mı (her okunuşta yeniden bakılır: başlatıldıktan sonra satır silinirse ekran söyler) */
  complete: boolean;
}
