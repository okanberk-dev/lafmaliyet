/**
 * Yurt dışı mağazasının Satışlar'ında ayın satırları perakende ürün kimliğine göre (docs/PARA-BICIMI.md › Mağazanın
 * Satışlar'ı). Kasa satırın adını eskiden yalnız ürün adıyla, güncellenince "ad · nitelikler" biçiminde gönderir; gruplama
 * ada bakmaz: satırın katalog ürününe bağlı günleri (`SalesLine.perakendeBaglari`) kimliğiyle toplanır, iki adla gelen aynı
 * çeşit tek satır olur, aynı adla gelen iki çeşit iki satır kalır. Ad, nitelik ve stok kodu katalogdan, dosyadaki gibi.
 *
 * Kimliği olmayan kalan (iki çeşidi tek satırda birleştirmiş eski gün, hizmet, katalogda bulunmayan kimlik, elle girilmiş
 * eski satır) `bagsiz`'da kasanın adıyla durur: iki bölümün toplamı ayın satırlarının toplamıdır. Bağlı / bağsız ayrımı brüt
 * marjınkiyle aynı (src/lib/yabanci-brut-marj.ts).
 *
 * Saf: DOM'a ve Next'e bağlı değil.
 */

import { monthSource } from "../asilpos/switch";
import type { SalesLine } from "../calc/types";
import { kurus } from "../money";

import { niteliklerOzeti, type UrunNiteligi } from "./katalog";

/** Satırın bağlı olduğu katalog ürünü (src/server/perakende/satis-urunleri.ts okur) */
export interface SatisUrunu {
  ad: string;
  sku: string | null;
  nitelikler: readonly UrunNiteligi[];
}

/** Bir çeşidin ay toplamı */
export interface CesitSatiri {
  /** Perakende ürününün kimliği */
  id: number;
  ad: string;
  /** Nitelik değerleri ("Krem · 24 cm"); niteliksiz üründe boş */
  nitelik: string;
  sku: string | null;
  qty: number;
  /** Ciro, KDV dahil */
  revenue: number;
}

/** Ürüne bağlanmayan satır (ya da satırın bağsız kalanı) */
export interface BagsizSatir {
  /** Satış satırının kimliği (AsilPOS'un ay toplamında eksi) */
  id: number;
  /** Kasanın gönderdiği ad */
  ad: string;
  qty: number;
  revenue: number;
  not: string | null;
  /** Elle girilmiş eski satır: veritabanında kendi kaydı var, silinebilir */
  elle: boolean;
}

export interface MagazaSatisGruplari {
  cesitler: CesitSatiri[];
  bagsiz: BagsizSatir[];
}

/** Adet kesirli olabilir (metre, kilo): üç ondalıkla toplanır, kayan nokta artığı kalmaz */
const adet = (n: number) => Math.round(n * 1000) / 1000;

const siralama = (a: { ad: string; revenue: number; id: number }, b: { ad: string; revenue: number; id: number }) =>
  b.revenue - a.revenue || a.ad.localeCompare(b.ad, "tr") || a.id - b.id;

type Satir = Pick<SalesLine, "id" | "posName" | "qty" | "revenue" | "note" | "asilpos" | "perakendeBaglari">;

/** Ayın satırlarını çeşitlere ve bağsız kalana ayırır; ikisi de ciroya göre azalan */
export function magazaSatisGruplari(satirlar: readonly Satir[], katalog: ReadonlyMap<number, SatisUrunu>): MagazaSatisGruplari {
  const cesitler = new Map<number, CesitSatiri>();
  const bagsiz: BagsizSatir[] = [];
  for (const l of satirlar) {
    let kalanAdet = l.qty;
    let kalanCiro = l.revenue;
    for (const b of l.perakendeBaglari ?? []) {
      const u = katalog.get(b.id);
      if (!u) continue;
      kalanAdet -= b.qty;
      kalanCiro -= b.revenue;
      const c = cesitler.get(b.id) ?? { id: b.id, ad: u.ad, nitelik: niteliklerOzeti(u.nitelikler), sku: u.sku, qty: 0, revenue: 0 };
      cesitler.set(b.id, { ...c, qty: adet(c.qty + b.qty), revenue: kurus(c.revenue + b.revenue) });
    }
    const qty = adet(kalanAdet);
    const revenue = kurus(kalanCiro);
    // Bütünüyle bağlı satırın kalanı yok; hiç bağı olmayan satır sıfır adet ve ciroyla da olsa durur
    if (qty === 0 && revenue === 0 && l.perakendeBaglari?.length) continue;
    bagsiz.push({ id: l.id, ad: l.posName, qty, revenue, not: l.note, elle: l.asilpos === undefined });
  }
  return { cesitler: [...cesitler.values()].sort(siralama), bagsiz: bagsiz.sort(siralama) };
}

/**
 * Ayın satırları AsilPOS'tan sayılır mı: `gecis-yok` geçiş günü girilmedi (gelen günler deneme sayılır, boş durum kurulumu
 * söyler), `once` ay geçiş gününden önce, `sayilir` ayın tamamı ya da geçişten sonraki günleri sayılır
 */
export type MagazaSatisDurumu = "gecis-yok" | "once" | "sayilir";

export function magazaSatisDurumu(month: string, gecisGunu: string | null): MagazaSatisDurumu {
  if (gecisGunu === null) return "gecis-yok";
  return monthSource(month, gecisGunu) === "modpos" ? "once" : "sayilir";
}
