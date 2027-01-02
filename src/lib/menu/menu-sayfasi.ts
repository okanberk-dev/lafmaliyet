import { effectiveLocalValue, effectiveText, HOME_BRANCH_ID } from "@/lib/prices/branch";

import { kasaListesiGuncel, type KasaMenuBildirimi } from "./gecis-raporu";
import type { MenuKaynagi } from "./pos-menu";

/**
 * Menü sayfası (`/panel/menu`; docs/ASILPOS.md › Menü sayfası): bir kafenin kasasına giden menü, kasadaki gibi. Burada
 * sayfanın verisinin biçimi ve sözleri; okuma src/server/menu/menu-sayfasi.ts, fiyat yazımı src/server/menu/menu-fiyati.ts.
 */

/** Kalemin fiyatının düzeltilebilir hâli (Uzaktan'ın fiyat ucuyla aynı görünüm: src/lib/asilpos/uzaktan-fiyat.ts › kalemGorunumu) */
export interface MenuKalemFiyati {
  /** Okunan fiyat durumunun özeti: yazımda geri gider, tutmazsa hiçbir şey yazılmaz */
  surum: string;
  priceMinor: number;
  priceMinorL: number;
  /** Fiyat buradan değişemezse nedeni; değişebiliyorsa null */
  engel: string | null;
  /** Anı gelmemiş fiyatlar (`priceMinor` null: o andan sonra taban fiyat) */
  bekleyen: { effectiveFrom: string; priceMinor: number | null; priceMinorL: number }[];
}

/** Kalem bu şubenin menüsünde değilse neden: her şubeden kaldırılmış, yalnız bu şubede kapalı, ürün kartı arşivli */
export type MenuKapali = "her-sube" | "bu-sube" | "arsiv";

export interface MenuKalemi {
  saleItemId: number;
  /** Ürün kartı (M ya da tek boy satırı) */
  productId: number;
  ad: string;
  /** `kategoriler[].key` */
  kategori: string;
  gorsel: string | null;
  /** laffogato.net'te de satılan ürün: değişiklik önce siteye yazılır */
  bagli: boolean;
  /** Kasaya giden fiyat, kuruş; tek boyda L 0 */
  priceMinor: number;
  priceMinorL: number;
  onMenu: boolean;
  kapali: MenuKapali | null;
  /** Menüdeki kalemin fiyat durumu; okunamadıysa null */
  fiyat: MenuKalemFiyati | null;
  /** Aynı kalemin satıldığı öbür şubeler. `kendi`: kendi fiyatıyla satıyor (değilse ana şubenin fiyatını izler) */
  digerleri: (MenuKalemFiyati & { id: string; ad: string; kendi: boolean })[];
}

export interface MenuSayfasi {
  branchId: string;
  kaynak: MenuKaynagi;
  /** Menünün şu anki işareti ve kasanın son bildirimi (kasaListesiGuncel) */
  isaret: string;
  kasa: KasaMenuBildirimi | null;
  /** Kasanın geçiş raporundaki engel sayısı; rapor yoksa null */
  raporEngeli: number | null;
  /** Menü sırasıyla */
  kategoriler: { key: string; ad: string }[];
  /** Kategori ve menü sırasıyla; menüde olmayanlar da */
  kalemler: MenuKalemi[];
  /** Ürün satırı eksik olduğu için listeye giremeyen kalemler */
  atlanan: { id: number; ad: string; neden: "no_rows" | "no_main_row"; productId: number | null }[];
  /** Kasaya siteden gelen ama panelde ürün kartı olmayan kalem sayısı */
  yalnizSitede: number;
  /** Kasada açılmış, panelde karşılığı olmayan ürün sayısı (Kasada var, panelde yok) */
  kasadaVar: number;
}

/** "bugün 14:05", "2 Ocak 14:05" (İstanbul) */
function anMetni(iso: string, now: Date): string {
  const [an, simdi] = [effectiveLocalValue(iso), effectiveLocalValue(now.toISOString())];
  return an && an.slice(0, 10) === simdi.slice(0, 10) ? `bugün ${an.slice(11, 16)}` : effectiveText(iso);
}

/** Üstteki tek satır: kasa bu listenin son hâlini aldı mı, listeyi en son ne zaman sordu */
export function kasaDurumu(v: Pick<MenuSayfasi, "kaynak" | "isaret" | "kasa">, now: Date): { ton: "green" | "amber" | "gray"; etiket: string; metin: string } {
  if (v.kaynak === "site") return { ton: "gray", etiket: "Kasa menüyü siteden alıyor", metin: "Bu şubenin kasası bu listeyi istemez." };
  const guncel = kasaListesiGuncel(v.kasa, v.isaret);
  if (guncel === null) return { ton: "gray", etiket: "Kasa bu listeyi henüz almadı", metin: "Kasa açıkken birkaç dakika içinde alır." };
  const son = v.kasa?.at ? `Son alış: ${anMetni(v.kasa.at, now)}.` : "";
  // Yalnız listenin verildiği bilinir: siteli ürün `karma`da kasaya siteden gelir, kasanın uygulaması da yanıttan sonradır
  if (guncel) return { ton: "green", etiket: "Kasa listeyi aldı", metin: son };
  return { ton: "amber", etiket: "Değişiklik kasaya gidiyor", metin: `Birkaç dakika sürer; gün kapalıysa gün açılınca alır. ${son}`.trim() };
}

/** Kipin tek cümlesi: hangi değişiklik hangi yoldan gider (docs/ASILPOS.md › Kasanın menü ucu) */
export const KAYNAK_CUMLESI: Record<MenuKaynagi, string> = {
  karma: "Geçiş dönemi: laffogato.net'te de satılan ürünün değişikliği önce siteye yazılır, kasa siteden alır; yalnız panelde olan ürün kasaya bu listeden gider. İkisi de buradan değişir.",
  site: "Kasa menüyü laffogato.net'ten alıyor: sitede de satılan ürünün değişikliği kasaya siteden gider, yalnız panelde olan ürün bu kasaya gitmez.",
  panel: "Kasanın menüsü bu listeden gelir: buradaki her değişiklik kasaya gider.",
};

/** Değişim bu orandan büyükse (ya da fiyat iki katını aşarsa) kaydetmeden önce sorulur: canlı fiyatta 150 yerine 15 yazılmasın (Uzaktan'ın eşiği) */
const BUYUK_DEGISIM = 0.5;

/** Yazılan fiyatlardan (kuruş) bugünkünden çok uzak olanın sorusu; yoksa null. İlki değil en büyüğü yazılır */
export function buyukDegisim(degisimler: readonly { eski: number; yeni: number }[]): { eski: number; yeni: number; yuzde: number } | null {
  const buyuk = degisimler
    .filter((d) => d.eski > 0 && d.yeni !== d.eski)
    .map((d) => ({ ...d, oran: (d.yeni - d.eski) / d.eski }))
    .filter((d) => Math.abs(d.oran) >= BUYUK_DEGISIM - 1e-9)
    .sort((a, b) => Math.abs(b.oran) - Math.abs(a.oran))[0];
  return buyuk ? { eski: buyuk.eski, yeni: buyuk.yeni, yuzde: Math.round(buyuk.oran * 100) } : null;
}

/**
 * Siteli ürün yalnız ana şubeden kaldırılamaz: öbür şube onun fiyatını izliyorsa fiyatsız kalırdı (sitenin kuralı,
 * src/lib/site-menu/listed.ts › planListed; sunucu yeniden sorar). Kaldırmaya basmadan önce söylenir
 */
export function yalnizKaldirEngeli(kalem: Pick<MenuKalemi, "bagli" | "digerleri">, sube: { id: string; ad: string }): string | null {
  if (!kalem.bagli || sube.id !== HOME_BRANCH_ID) return null;
  const izleyen = kalem.digerleri.filter((d) => !d.kendi).map((d) => d.ad);
  return izleyen.length ? `${izleyen.join(" ve ")} bu ürünü ${sube.ad} fiyatıyla satıyor. Önce Fiyatlar'da ${izleyen.join(" ve ")} için kendi fiyatını girin, sonra buradan kaldırın.` : null;
}

/** Seçimin adı: kalem kaç şubede satılıyorsa ("İki şubede de", üç ve üstünde "Bütün şubelerde") */
export const hepsiEtiketi = (subeSayisi: number): string => (subeSayisi === 2 ? "İki şubede de" : "Bütün şubelerde");

/** Listeye giremeyen kalemin nedeni ve ne yapılacağı */
export const ATLANAN_METNI: Record<MenuSayfasi["atlanan"][number]["neden"], string> = {
  no_rows: "ürün kartı silinmiş; satılacaksa “Yeni ürün” ile yeniden açın",
  no_main_row: "yalnız L boyu var; ürüne M boyunu ekleyin",
};
